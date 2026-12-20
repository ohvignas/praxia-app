import { describe, it, expect, vi } from "vitest";
import { fakeMailProvider, makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";
import {
  handleConnectImap, handleSyncAccount, handleListFolders, handleListThreads,
  handleGetThread, handleSendMail, handleMarkThreadSeen, handleGetAttachmentContent,
  handleAttachToCase,
} from "../../src/api/v1/praxia/mail/handlers.js";
import type { CaseDocumentListResponse } from "../../src/api/v1/praxia/types.js";

async function connectedAndSynced() {
  const ctx = makePraxiaCtx();
  const c = await handleConnectImap({ email: "h@b.fr", host: "h", port: 993, secure: true, user: "u", pass: "p", smtpHost: "s", smtpPort: 465 }, "valid-token", ctx);
  const accountId = (c as { body: { id: string } }).body.id;
  await handleSyncAccount(accountId, "valid-token", ctx);
  return { ctx, accountId };
}

describe("mail read/send handlers", () => {
  it("liste folders/threads, lit un thread (marqué lu), envoie, marque lu", async () => {
    const { ctx, accountId } = await connectedAndSynced();

    const folders = await handleListFolders(accountId, "valid-token", ctx) as { ok: true; body: { data: Array<{ id: string; role: string }> } };
    expect(folders.ok).toBe(true);
    const inbox = folders.body.data.find((f) => f.role === "inbox");
    expect(inbox).toBeTruthy();

    const threads = await handleListThreads(accountId, inbox!.id, "valid-token", ctx) as { ok: true; body: { data: Array<{ id: string; from_addr: string | null }> } };
    expect(threads.body.data).toHaveLength(1);
    const threadId = threads.body.data[0]!.id;

    const detail = await handleGetThread(threadId, "valid-token", ctx) as { ok: true; body: { thread: { unread: boolean }; messages: unknown[] } };
    expect(detail.body.messages).toHaveLength(1);
    expect(detail.body.thread.unread).toBe(false);

    const sent = await handleSendMail({ account_id: accountId, to: ["x@y.fr"], subject: "RE: s", text: "Bonjour" }, "valid-token", ctx);
    expect(sent.ok).toBe(true);

    const seen = await handleMarkThreadSeen(threadId, "valid-token", ctx);
    expect(seen.ok).toBe(true);
  });

  it("le détail de fil expose les métadonnées des pièces jointes", async () => {
    const { ctx, accountId } = await connectedAndSynced();
    const folders = await handleListFolders(accountId, "valid-token", ctx) as { ok: true; body: { data: Array<{ id: string; role: string }> } };
    const inbox = folders.body.data.find((f) => f.role === "inbox")!;
    const threads = await handleListThreads(accountId, inbox.id, "valid-token", ctx) as { ok: true; body: { data: Array<{ id: string }> } };
    const threadId = threads.body.data[0]!.id;

    const r = await handleGetThread(threadId, "valid-token", ctx) as { ok: true; body: { messages: Array<{ attachments: Array<{ id: string; filename: string; mime: string; size: number }> }> } };
    expect(r.body.messages[0]!.attachments.map((a) => a.filename)).toEqual(["piece.pdf"]);
    expect(r.body.messages[0]!.attachments[0]!.mime).toBe("application/pdf");
  });

  it("téléchargement : fetch provider au 1er appel, cache ensuite, IDOR 404", async () => {
    const { ctx, accountId } = await connectedAndSynced();
    const folders = await handleListFolders(accountId, "valid-token", ctx) as { ok: true; body: { data: Array<{ id: string; role: string }> } };
    const inbox = folders.body.data.find((f) => f.role === "inbox")!;
    const threads = await handleListThreads(accountId, inbox.id, "valid-token", ctx) as { ok: true; body: { data: Array<{ id: string }> } };
    const detail = await handleGetThread(threads.body.data[0]!.id, "valid-token", ctx) as { ok: true; body: { messages: Array<{ attachments: Array<{ id: string }> }> } };
    const attId = detail.body.messages[0]!.attachments[0]!.id;

    // 1er appel : cache miss → fetch provider, puis mise en cache
    const dl = await handleGetAttachmentContent(attId, "valid-token", ctx);
    expect(dl.ok).toBe(true);
    if (dl.ok) {
      expect(dl.body.filename).toBe("piece.pdf");
      expect(dl.body.mime).toBe("application/pdf");
      expect(dl.body.content.toString()).toBe("contenu-pj-test");
    }

    // 2e appel : servi depuis le cache même si le provider est cassé
    ctx.mailProviderFactory = () => ({ ...fakeMailProvider, fetchAttachment: () => Promise.reject(new Error("réseau coupé")) });
    const dl2 = await handleGetAttachmentContent(attId, "valid-token", ctx);
    expect(dl2.ok).toBe(true);
    if (dl2.ok) expect(dl2.body.content.toString()).toBe("contenu-pj-test");

    // IDOR / id inconnu → 404
    const notFound = await handleGetAttachmentContent("id-inexistant", "valid-token", ctx);
    expect(notFound.ok).toBe(false);
    if (!notFound.ok) expect(notFound.status).toBe(404);
  });

  it("verse une PJ au dossier (pipeline pièces réutilisé)", async () => {
    // PJ avec un vrai en-tête %PDF : le scan magic-bytes du pipeline pièces
    // doit passer honnêtement (le fake par défaut n'est pas un vrai PDF).
    const ctx = makePraxiaCtx();
    ctx.mailProviderFactory = () => ({
      ...fakeMailProvider,
      fetchAttachment: () => Promise.resolve(Buffer.from("%PDF-1.4 contenu-pj-test")),
    });
    const c = await handleConnectImap({ email: "h@b.fr", host: "h", port: 993, secure: true, user: "u", pass: "p", smtpHost: "s", smtpPort: 465 }, "valid-token", ctx);
    const accountId = (c as { body: { id: string } }).body.id;
    await handleSyncAccount(accountId, "valid-token", ctx);
    const folders = await handleListFolders(accountId, "valid-token", ctx) as { ok: true; body: { data: Array<{ id: string; role: string }> } };
    const inbox = folders.body.data.find((f) => f.role === "inbox")!;
    const threads = await handleListThreads(accountId, inbox.id, "valid-token", ctx) as { ok: true; body: { data: Array<{ id: string }> } };
    const detail = await handleGetThread(threads.body.data[0]!.id, "valid-token", ctx) as { ok: true; body: { messages: Array<{ attachments: Array<{ id: string }> }> } };
    const attId = detail.body.messages[0]!.attachments[0]!.id;

    const importSpy = vi.fn(
      (_args: { caseId: string; sourcePaths: string[] }): Promise<CaseDocumentListResponse> =>
        Promise.resolve({ data: [] }),
    );
    const opts = { dataDir: "/tmp/praxia-test-non-utilise", documents: { import: importSpy } };

    const r = await handleAttachToCase(attId, { case_id: SAMPLE_CASE.id }, "valid-token", ctx, opts);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.document_filename).toBe("piece.pdf");
    expect(importSpy).toHaveBeenCalledTimes(1);
    // Le fichier passé au service d'import porte le bon nom et le bon dossier.
    const args = importSpy.mock.calls[0]![0];
    expect(args.caseId).toBe(SAMPLE_CASE.id);
    expect(args.sourcePaths[0]).toMatch(/piece\.pdf$/);
  });

  it("attach-to-case : 400 si case_id manquant", async () => {
    const { ctx, accountId } = await connectedAndSynced();
    const folders = await handleListFolders(accountId, "valid-token", ctx) as { ok: true; body: { data: Array<{ id: string; role: string }> } };
    const inbox = folders.body.data.find((f) => f.role === "inbox")!;
    const threads = await handleListThreads(accountId, inbox.id, "valid-token", ctx) as { ok: true; body: { data: Array<{ id: string }> } };
    const detail = await handleGetThread(threads.body.data[0]!.id, "valid-token", ctx) as { ok: true; body: { messages: Array<{ attachments: Array<{ id: string }> }> } };
    const attId = detail.body.messages[0]!.attachments[0]!.id;

    const importSpy = vi.fn((): Promise<CaseDocumentListResponse> => Promise.resolve({ data: [] }));
    const r = await handleAttachToCase(attId, {}, "valid-token", ctx, { dataDir: "/tmp/praxia-test-non-utilise", documents: { import: importSpy } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
    expect(importSpy).not.toHaveBeenCalled();
  });

  it("handleGetAttachmentContent : refuse sans bearer valide", async () => {
    const { ctx } = await connectedAndSynced();
    expect((await handleGetAttachmentContent("att-x", "bad-token", ctx)).ok).toBe(false);
  });

  it("getThread 404 pour un id inconnu", async () => {
    const { ctx } = await connectedAndSynced();
    expect((await handleGetThread("nope", "valid-token", ctx)).ok).toBe(false);
  });

  it("tri chronologique robuste : un thread ISO ancien < un thread RFC822 récent", async () => {
    // Seed manuel : compte + dossier + 2 threads aux dates mixtes (legacy RFC822 vs ISO)
    const ctx = makePraxiaCtx();
    const acc = ctx.mail.createAccount({
      cabinet_id: "cab-1",
      provider: "imap",
      email: "test@chrono.fr",
      display_name: null,
      auth_blob: "{}",
    });
    const folder = ctx.mail.upsertFolder({
      account_id: acc.id,
      remote_id: "INBOX",
      name: "Inbox",
      role: "inbox",
      unread_count: 2,
    });
    // Thread "ancien" : date RFC822 (legacy), chronologiquement antérieur
    // En tri lexical DESC, 'T' > '2' donc "Tue,..." serait mis AVANT "2026-..." par erreur.
    ctx.mail.upsertThread({
      account_id: acc.id,
      folder_id: folder.id,
      remote_id: "T-ancien",
      subject: "ancien",
      snippet: null,
      last_message_at: "Tue, 01 Jun 2026 10:00:00 +0200",
      unread: false,
      has_attachments: false,
    });
    // Thread "récent" : date ISO, chronologiquement postérieur
    ctx.mail.upsertThread({
      account_id: acc.id,
      folder_id: folder.id,
      remote_id: "T-recent",
      subject: "récent",
      snippet: null,
      last_message_at: "2026-06-11T09:00:00.000Z",
      unread: false,
      has_attachments: false,
    });

    const result = await handleListThreads(acc.id, folder.id, "valid-token", ctx) as { ok: true; body: { data: Array<{ subject: string }> } };
    expect(result.ok).toBe(true);
    // Le thread le plus récent doit arriver en premier
    expect(result.body.data[0]!.subject).toBe("récent");
    expect(result.body.data[1]!.subject).toBe("ancien");
  });
});

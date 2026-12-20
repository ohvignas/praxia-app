import { describe, it, expect } from "vitest";
import { makePraxiaCtx } from "./_fixtures.js";
import { handleConnectImap, handleSyncAccount, handleListFolders, handleListThreads, handleLinkThreadToCase, handleListThreadsByCase } from "../../src/api/v1/praxia/mail/handlers.js";

const SAMPLE_CASE_ID = "00000000-aaaa-aaaa-aaaa-000000000001";

async function setup() {
  const ctx = makePraxiaCtx();
  const c = await handleConnectImap({ email: "h@b.fr", host: "h", port: 993, secure: true, user: "u", pass: "p", smtpHost: "s", smtpPort: 465 }, "valid-token", ctx);
  const accountId = (c as { body: { id: string } }).body.id;
  await handleSyncAccount(accountId, "valid-token", ctx);
  const folders = await handleListFolders(accountId, "valid-token", ctx) as { body: { data: Array<{ id: string; role: string }> } };
  const inbox = folders.body.data.find((f) => f.role === "inbox")!;
  const threads = await handleListThreads(accountId, inbox.id, "valid-token", ctx) as { body: { data: Array<{ id: string }> } };
  return { ctx, threadId: threads.body.data[0]!.id };
}

describe("dossier linking", () => {
  it("lie un thread à un dossier valide, puis le liste par dossier", async () => {
    const { ctx, threadId } = await setup();
    const link = await handleLinkThreadToCase(threadId, { case_id: SAMPLE_CASE_ID }, "valid-token", ctx);
    expect(link.ok).toBe(true);
    const byCase = await handleListThreadsByCase(SAMPLE_CASE_ID, "valid-token", ctx) as { ok: true; body: { data: Array<{ id: string; case_id: string | null }> } };
    expect(byCase.body.data).toHaveLength(1);
    expect(byCase.body.data[0]?.id).toBe(threadId);
    expect(byCase.body.data[0]?.case_id).toBe(SAMPLE_CASE_ID);
  });
  it("refuse un dossier inexistant (404)", async () => {
    const { ctx, threadId } = await setup();
    const r = await handleLinkThreadToCase(threadId, { case_id: "unknown-case" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
  });
  it("délie (case_id null)", async () => {
    const { ctx, threadId } = await setup();
    await handleLinkThreadToCase(threadId, { case_id: SAMPLE_CASE_ID }, "valid-token", ctx);
    const unlink = await handleLinkThreadToCase(threadId, { case_id: null }, "valid-token", ctx);
    expect(unlink.ok).toBe(true);
    const byCase = await handleListThreadsByCase(SAMPLE_CASE_ID, "valid-token", ctx) as { body: { data: unknown[] } };
    expect(byCase.body.data).toHaveLength(0);
  });

  it("tri chronologique desc : date RFC822 ancienne et ISO récente → ISO en premier", async () => {
    // Setup : un compte + un dossier inbox, puis on insère directement 2 threads
    // avec des dates volontairement différentes pour tester le tri.
    const ctx = makePraxiaCtx();
    const c = await handleConnectImap({ email: "h@b.fr", host: "h", port: 993, secure: true, user: "u", pass: "p", smtpHost: "s", smtpPort: 465 }, "valid-token", ctx);
    const accountId = (c as { body: { id: string } }).body.id;
    await handleSyncAccount(accountId, "valid-token", ctx);
    const foldersRes = await handleListFolders(accountId, "valid-token", ctx) as { body: { data: Array<{ id: string; role: string }> } };
    const inbox = foldersRes.body.data.find((f) => f.role === "inbox")!;

    // Insérer un deuxième thread avec une date RFC822 ancienne (avant le thread
    // seedé à 2026-05-30T10:14:00.000Z) pour contrôler l'ordre attendu.
    const oldThread = ctx.mail.upsertThread({
      account_id: accountId,
      folder_id: inbox.id,
      remote_id: "T-OLD",
      subject: "Ancien (RFC822)",
      snippet: "ancien",
      last_message_at: "Mon, 02 Jan 2026 08:00:00 +0000",
      unread: false,
      has_attachments: false,
    });
    const recentThread = ctx.mail.upsertThread({
      account_id: accountId,
      folder_id: inbox.id,
      remote_id: "T-RECENT",
      subject: "Récent (ISO)",
      snippet: "récent",
      last_message_at: "2026-06-11T12:00:00.000Z",
      unread: false,
      has_attachments: false,
    });

    // Lier les deux threads au même dossier
    ctx.mail.linkThreadToCase({ id: oldThread.id, account_id: accountId, case_id: SAMPLE_CASE_ID });
    ctx.mail.linkThreadToCase({ id: recentThread.id, account_id: accountId, case_id: SAMPLE_CASE_ID });

    const byCase = await handleListThreadsByCase(SAMPLE_CASE_ID, "valid-token", ctx) as { ok: true; body: { data: Array<{ id: string; subject: string }> } };
    expect(byCase.ok).toBe(true);
    expect(byCase.body.data).toHaveLength(2);
    // Le thread le plus récent (ISO 2026-06-11) doit être en premier
    expect(byCase.body.data[0]?.id).toBe(recentThread.id);
    expect(byCase.body.data[1]?.id).toBe(oldThread.id);
  });
});

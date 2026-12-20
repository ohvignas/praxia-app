import { describe, it, expect } from "vitest";
import { makePraxiaCtx } from "./_fixtures.js";
import { handleConnectImap, handleSyncAccount, handleListFolders, handleListThreads, handleSummarizeThread, handleDraftReply } from "../../src/api/v1/praxia/mail/handlers.js";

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

describe("IA Alia", () => {
  it("résume un thread via le LLM local", async () => {
    const { ctx, threadId } = await setup();
    const r = await handleSummarizeThread(threadId, "valid-token", ctx) as { ok: true; body: { summary: string } };
    expect(r.ok).toBe(true);
    expect(r.body.summary.length).toBeGreaterThan(0);
  });
  it("génère un brouillon de réponse", async () => {
    const { ctx, threadId } = await setup();
    const r = await handleDraftReply(threadId, { instruction: "Réponds poliment que je confirme réception." }, "valid-token", ctx) as { ok: true; body: { draft: string } };
    expect(r.ok).toBe(true);
    expect(r.body.draft.length).toBeGreaterThan(0);
  });
  it("404 pour un thread inconnu", async () => {
    const { ctx } = await setup();
    expect((await handleSummarizeThread("nope", "valid-token", ctx)).ok).toBe(false);
  });
  it("R-OM5 : résumé et brouillon suivent le moteur du chat (client aiguillé), pas le client local fixe", async () => {
    const { ctx, threadId } = await setup();
    const calls: string[] = [];
    Object.assign(ctx, {
      llm: { chat: () => Promise.reject(new Error("le client local fixe ne doit pas servir le mail")) },
      chatLlm: {
        chat: () => {
          calls.push("chat");
          return Promise.resolve({ message: { role: "assistant", content: "Réponse du moteur choisi." }, done: true });
        },
      },
    });
    const s = (await handleSummarizeThread(threadId, "valid-token", ctx)) as { ok: true; body: { summary: string } };
    const d = (await handleDraftReply(threadId, {}, "valid-token", ctx)) as { ok: true; body: { draft: string } };
    expect(s.body.summary).toBe("Réponse du moteur choisi.");
    expect(d.body.draft).toBe("Réponse du moteur choisi.");
    expect(calls).toHaveLength(2);
  });
});

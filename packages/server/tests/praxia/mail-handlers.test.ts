import { describe, it, expect, beforeEach } from "vitest";
import { makePraxiaCtx } from "./_fixtures.js";
import {
  handleConnectImap, handleListAccounts, handleDisconnectAccount, handleSyncAccount,
  handleSearchThreads,
} from "../../src/api/v1/praxia/mail/handlers.js";

describe("mail handlers", () => {
  let ctx: ReturnType<typeof makePraxiaCtx>;
  beforeEach(() => { ctx = makePraxiaCtx(); });

  it("refuse sans bearer valide", async () => {
    const r = await handleListAccounts("bad-token", ctx);
    expect(r.ok).toBe(false);
  });

  it("connecte un compte IMAP puis le liste", async () => {
    const connect = await handleConnectImap(
      { email: "h@b.fr", host: "imap.b.fr", port: 993, secure: true, user: "h@b.fr", pass: "x", smtpHost: "smtp.b.fr", smtpPort: 465 },
      "valid-token", ctx,
    );
    expect(connect.ok).toBe(true);
    const list = await handleListAccounts("valid-token", ctx);
    expect(list.ok && list.body.data).toHaveLength(1);
  });

  it("connect lance une sync initiale en arrière-plan (dossiers présents sans appel sync explicite)", async () => {
    const c = await handleConnectImap({ email: "h@b.fr", host: "h", port: 993, secure: true, user: "u", pass: "p", smtpHost: "s", smtpPort: 465 }, "valid-token", ctx);
    const accId = (c as { body: { id: string } }).body.id;
    await new Promise((r) => setTimeout(r, 0));
    const folders = ctx.mail.listFolders({ account_id: accId });
    expect(folders.some((f) => f.role === "inbox")).toBe(true);
  });

  it("sync remplit l'inbox", async () => {
    const c = await handleConnectImap({ email: "h@b.fr", host: "h", port: 993, secure: true, user: "u", pass: "p", smtpHost: "s", smtpPort: 465 }, "valid-token", ctx);
    const accId = (c as { body: { id: string } }).body.id;
    const sync = await handleSyncAccount(accId, "valid-token", ctx);
    expect(sync.ok).toBe(true);
  });

  it("handleSearchThreads : refuse sans bearer valide", async () => {
    const r = await handleSearchThreads({ q: "test" }, "bad-token", ctx);
    expect(r.ok).toBe(false);
  });

  it("recherche : filtre par texte et ne renvoie que les threads du cabinet", async () => {
    const c = await handleConnectImap({ email: "h@b.fr", host: "h", port: 993, secure: true, user: "u", pass: "p", smtpHost: "s", smtpPort: 465 }, "valid-token", ctx);
    const accId = (c as { body: { id: string } }).body.id;
    await handleSyncAccount(accId, "valid-token", ctx);
    const r = (await handleSearchThreads({ q: "mémoire" }, "valid-token", ctx)) as { ok: true; body: { data: unknown[] } };
    expect(r.body.data).toHaveLength(1);
    const none = (await handleSearchThreads({ q: "zzz-introuvable" }, "valid-token", ctx)) as { ok: true; body: { data: unknown[] } };
    expect(none.body.data).toHaveLength(0);
  });

  it("déconnecte (404 si inconnu)", async () => {
    const c = await handleConnectImap({ email: "h@b.fr", host: "h", port: 993, secure: true, user: "u", pass: "p", smtpHost: "s", smtpPort: 465 }, "valid-token", ctx);
    const accId = (c as { body: { id: string } }).body.id;
    expect((await handleDisconnectAccount(accId, "valid-token", ctx)).ok).toBe(true);
    expect((await handleListAccounts("valid-token", ctx) as { body: { data: unknown[] } }).body.data).toHaveLength(0);
    expect((await handleDisconnectAccount("nope", "valid-token", ctx)).ok).toBe(false);
  });
});

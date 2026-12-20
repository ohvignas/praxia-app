import { describe, it, expect, beforeEach } from "vitest";
import { makePraxiaCtx } from "./_fixtures.js";
import { handleConnectImap, handleSyncAccount } from "../../src/api/v1/praxia/mail/handlers.js";

describe("sync_error notification trigger", () => {
  let ctx: ReturnType<typeof makePraxiaCtx>;
  beforeEach(() => { ctx = makePraxiaCtx(); });

  it("creates a sync_error notification when a sync throws", async () => {
    const c = await handleConnectImap(
      { email: "h@b.fr", host: "h", port: 993, secure: true, user: "u", pass: "p", smtpHost: "s", smtpPort: 465 },
      "valid-token", ctx,
    );
    const accId = (c as { body: { id: string } }).body.id;

    // Force the provider to fail this sync.
    ctx.mailProviderFactory = () => ({
      verify: () => Promise.resolve(true),
      listFolders: () => Promise.reject(new Error("IMAP down")),
      listThreads: () => Promise.reject(new Error("IMAP down")),
      getMessages: () => Promise.reject(new Error("IMAP down")),
      send: () => Promise.resolve(),
      fetchAttachment: () => Promise.resolve(Buffer.from("")),
    });

    const r = await handleSyncAccount(accId, "valid-token", ctx);
    expect(r.ok).toBe(false);

    const notif = ctx.notifications.list({ cabinet_id: "cab-1" }).find((n) => n.type === "sync_error");
    expect(notif).toBeTruthy();
    expect(notif?.severity).toBe("warning");
  });
});

import { describe, expect, it } from "vitest";
import {
  handleLinkThreadToCase,
  handleLinkThreadToClient,
  handleListThreadsByClient,
} from "../../src/api/v1/praxia/mail/handlers.js";
import * as praxiaBarrel from "../../src/api/v1/praxia/index.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

function seedThread(ctx: ReturnType<typeof makePraxiaCtx>) {
  let acc = ctx.mail.listAccounts({ cabinet_id: "cab-1" })[0];
  if (!acc) {
    acc = ctx.mail.createAccount({
      cabinet_id: "cab-1",
      provider: "imap",
      email: "test@cab.fr",
      display_name: null,
      auth_blob: "{}",
    });
  }
  const folder = ctx.mail.upsertFolder({ account_id: acc.id, remote_id: "INBOX2", name: "Inbox", role: "inbox", unread_count: 0 });
  return ctx.mail.upsertThread({
    account_id: acc.id,
    folder_id: folder.id,
    remote_id: "remote-t-link",
    subject: "Sujet test",
    snippet: null,
    last_message_at: "2026-01-01T00:00:00.000Z",
    unread: false,
    has_attachments: false,
  });
}

describe("handleLinkThreadToClient", () => {
  it("200 + lie le client", async () => {
    const ctx = makePraxiaCtx();
    const thread = seedThread(ctx);
    const r = await handleLinkThreadToClient(
      thread.id,
      { client_id: "00000000-cccc-cccc-cccc-000000000001" },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    const updated = ctx.mail.getThread({ id: thread.id, cabinet_id: "cab-1" });
    expect(updated?.client_id).toBe("00000000-cccc-cccc-cccc-000000000001");
  });

  it("404 si client inconnu", async () => {
    const ctx = makePraxiaCtx();
    const thread = seedThread(ctx);
    const r = await handleLinkThreadToClient(thread.id, { client_id: "missing" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(404);
  });
});

describe("handleLinkThreadToCase + client", () => {
  it("pose client_id depuis le dossier si absent", async () => {
    const ctx = makePraxiaCtx();
    const thread = seedThread(ctx);
    const r = await handleLinkThreadToCase(thread.id, { case_id: SAMPLE_CASE.id }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    const updated = ctx.mail.getThread({ id: thread.id, cabinet_id: "cab-1" });
    expect(updated?.case_id).toBe(SAMPLE_CASE.id);
    expect(updated?.client_id).toBe("00000000-cccc-cccc-cccc-000000000001");
  });

  it("400 si dossier d'un autre client", async () => {
    const ctx = makePraxiaCtx();
    const thread = seedThread(ctx);
    ctx.mail.linkThreadToClient({ id: thread.id, account_id: thread.account_id, client_id: "00000000-cccc-cccc-cccc-000000000001" });
    ctx.cases.get.mockResolvedValueOnce({ ...SAMPLE_CASE, client_id: "other-client-id" });
    const r = await handleLinkThreadToCase(thread.id, { case_id: SAMPLE_CASE.id }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });
});

describe("handleListThreadsByClient", () => {
  it("200 + threads du client", async () => {
    const ctx = makePraxiaCtx();
    const thread = seedThread(ctx);
    ctx.mail.linkThreadToClient({
      id: thread.id,
      account_id: thread.account_id,
      client_id: "00000000-cccc-cccc-cccc-000000000001",
    });
    const r = await handleListThreadsByClient("00000000-cccc-cccc-cccc-000000000001", "valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.data.some((t) => t.id === thread.id)).toBe(true);
  });
});

describe("barrel mail (câblage HTTP client threads)", () => {
  it("exporte handleListThreadsByClient", () => {
    expect(typeof praxiaBarrel.handleListThreadsByClient).toBe("function");
  });
});

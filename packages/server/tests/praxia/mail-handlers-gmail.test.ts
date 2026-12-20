import { describe, it, expect } from "vitest";
import { makePraxiaCtx } from "./_fixtures.js";
import { handleConnectGmail, handleListAccounts } from "../../src/api/v1/praxia/mail/handlers.js";

describe("handleConnectGmail", () => {
  it("connecte un compte Gmail puis le liste avec provider=gmail", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleConnectGmail({ email: "h@gmail.com", accessToken: "a", refreshToken: "r", expiresAt: 0 }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    const list = await handleListAccounts("valid-token", ctx) as { ok: true; body: { data: Array<{ provider: string }> } };
    expect(list.body.data[0]?.provider).toBe("gmail");
  });
  it("rejette un payload invalide (email manquant)", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleConnectGmail({ accessToken: "a", refreshToken: "r", expiresAt: 0 }, "valid-token", ctx);
    expect(r.ok).toBe(false);
  });
});

import { describe, it, expect } from "vitest";
import { makePraxiaCtx } from "./_fixtures.js";
import { handleConnectMicrosoft, handleListAccounts } from "../../src/api/v1/praxia/mail/handlers.js";

describe("handleConnectMicrosoft", () => {
  it("connecte un compte Microsoft (tokens) puis le liste avec provider=microsoft", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleConnectMicrosoft({ email: "h@b.fr", accessToken: "a", refreshToken: "r", expiresAt: 0 }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    const list = await handleListAccounts("valid-token", ctx) as { ok: true; body: { data: Array<{ provider: string; email: string }> } };
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]?.provider).toBe("microsoft");
  });
  it("rejette un payload invalide (email manquant)", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleConnectMicrosoft({ accessToken: "a", refreshToken: "r", expiresAt: 0 }, "valid-token", ctx);
    expect(r.ok).toBe(false);
  });
});

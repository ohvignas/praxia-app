import { describe, expect, it, vi } from "vitest";

import { handleLogin, makeJwtBearerAuth, type LoginContext } from "../../src/auth/login.js";
import { hashPassword } from "../../src/auth/password.js";
import { InMemoryRateLimiter } from "../../src/auth/rate-limiter.js";
import type { UserRecord } from "../../src/auth/types.js";

const SECRET = "test-secret-very-long-key";

function makeUser(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    id: 42,
    cabinet_id: "cab-1",
    email: "test@example.com",
    password_hash: hashPassword("correct-horse"),
    role: "lawyer",
    is_active: true,
    created_at: "2026-05-19T10:00:00.000Z",
    ...overrides,
  };
}

function makeCtx(user: UserRecord | null = makeUser()): LoginContext & { audit: { log: ReturnType<typeof vi.fn> } } {
  const audit = { log: vi.fn(() => Promise.resolve()) };
  const users = { findByEmail: vi.fn(() => Promise.resolve(user)) };
  return {
    audit,
    users,
    rate: new InMemoryRateLimiter({ maxAttempts: 5, windowMs: 60_000 }),
    jwtSecret: SECRET,
  };
}

describe("handleLogin — happy path", () => {
  it("200 + access_token + user info", async () => {
    const r = await handleLogin({ email: "test@example.com", password: "correct-horse" }, "ip-1", makeCtx());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body.token_type).toBe("Bearer");
      expect(r.body.user.role).toBe("lawyer");
      expect(r.body.access_token.split(".").length).toBe(3);
    }
  });

  it("normalise l'email en lowercase", async () => {
    const findByEmail = vi.fn(() => Promise.resolve(makeUser()));
    const ctx: LoginContext = {
      audit: { log: vi.fn(() => Promise.resolve()) },
      users: { findByEmail },
      rate: new InMemoryRateLimiter({ maxAttempts: 5, windowMs: 60_000 }),
      jwtSecret: SECRET,
    };
    await handleLogin({ email: "Test@Example.com", password: "correct-horse" }, "ip-1", ctx);
    expect(findByEmail).toHaveBeenCalledWith("test@example.com");
  });
});

describe("handleLogin — échecs", () => {
  it("401 si user pas trouvé", async () => {
    const r = await handleLogin({ email: "x@y.com", password: "p" }, "ip-1", makeCtx(null));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("401 si mauvais password", async () => {
    const r = await handleLogin(
      { email: "test@example.com", password: "wrong" },
      "ip-1",
      makeCtx(),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("401 si user désactivé", async () => {
    const r = await handleLogin(
      { email: "test@example.com", password: "correct-horse" },
      "ip-1",
      makeCtx(makeUser({ is_active: false })),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("400 si email invalide", async () => {
    const r = await handleLogin({ email: "not-email", password: "p" }, "ip-1", makeCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });
});

describe("handleLogin — rate limit 5/fenêtre", () => {
  it("429 après 5 échecs depuis la même IP", async () => {
    const ctx = makeCtx(null);
    for (let i = 0; i < 5; i++) {
      const r = await handleLogin({ email: "x@y.com", password: "p" }, "ip-1", ctx);
      expect(r.status).toBe(401);
    }
    const r = await handleLogin({ email: "x@y.com", password: "p" }, "ip-1", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.status).toBe(429);
      expect(r.body.error.type).toBe("rate_limit_error");
    }
  });

  it("succès reset le compteur", async () => {
    const ctx = makeCtx();
    // 4 échecs (mauvais password) puis 1 succès → compteur reset
    for (let i = 0; i < 4; i++) {
      await handleLogin({ email: "test@example.com", password: "wrong" }, "ip-1", ctx);
    }
    const r = await handleLogin(
      { email: "test@example.com", password: "correct-horse" },
      "ip-1",
      ctx,
    );
    expect(r.ok).toBe(true);
    // après succès, peut retenter sans throttle
    const r2 = await handleLogin({ email: "test@example.com", password: "wrong" }, "ip-1", ctx);
    expect(r2.status).toBe(401);
  });
});

describe("makeJwtBearerAuth — wire avec handlers Plan 27/28", () => {
  it("verifyBearer accepte un JWT valide", async () => {
    const auth = makeJwtBearerAuth({ jwtSecret: SECRET });
    const r = await handleLogin(
      { email: "test@example.com", password: "correct-horse" },
      "ip-1",
      makeCtx(makeUser({ role: "admin" })),
    );
    if (!r.ok) throw new Error("login failed in setup");
    const verified = await auth.verifyBearer(r.body.access_token);
    expect(verified).not.toBeNull();
    expect(verified?.isAdmin).toBe(true);
    expect(verified?.role).toBe("admin");
  });

  it("verifyBearer rejette null / token invalide", async () => {
    const auth = makeJwtBearerAuth({ jwtSecret: SECRET });
    expect(await auth.verifyBearer(null)).toBeNull();
    expect(await auth.verifyBearer("invalid.jwt.token")).toBeNull();
  });
});

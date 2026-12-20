import { describe, expect, it } from "vitest";

import { DEFAULT_TTL_SECONDS, signJwt, verifyJwt } from "../../src/auth/jwt.js";

const SECRET = "test-secret-very-long-key";

describe("signJwt + verifyJwt", () => {
  it("round-trip d'une payload valide", () => {
    const token = signJwt(SECRET, { userId: 1, cabinetId: "cab-1", role: "lawyer" });
    const r = verifyJwt(SECRET, token);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.payload.sub).toBe(1);
      expect(r.payload.role).toBe("lawyer");
      expect(r.payload.exp - r.payload.iat).toBe(DEFAULT_TTL_SECONDS);
    }
  });

  it("rejette avec un secret différent", () => {
    const token = signJwt(SECRET, { userId: 1, cabinetId: "c", role: "admin" });
    const r = verifyJwt("other-secret", token);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("bad_signature");
  });

  it("détecte un token expiré", () => {
    const past = Math.floor(Date.now() / 1000) - DEFAULT_TTL_SECONDS - 60;
    const token = signJwt(SECRET, { userId: 1, cabinetId: "c", role: "admin", iat: past });
    const r = verifyJwt(SECRET, token);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("expired");
  });

  it("détecte token malformé", () => {
    expect(verifyJwt(SECRET, "not.a.jwt.too.many.parts").ok).toBe(false);
    expect(verifyJwt(SECRET, "abc").ok).toBe(false);
  });

  it("détecte signature tampered", () => {
    const t = signJwt(SECRET, { userId: 1, cabinetId: "c", role: "admin" });
    const parts = t.split(".");
    const tampered = `${parts[0]}.${parts[1]}.${"a".repeat(parts[2]!.length)}`;
    const r = verifyJwt(SECRET, tampered);
    expect(r.ok).toBe(false);
  });

  it("TTL personnalisé", () => {
    const token = signJwt(SECRET, { userId: 1, cabinetId: "c", role: "lawyer", ttlSeconds: 60 });
    const r = verifyJwt(SECRET, token);
    if (r.ok) expect(r.payload.exp - r.payload.iat).toBe(60);
  });
});

import { describe, expect, it } from "vitest";

import {
  enrollUri,
  generateSecret,
  generateTotp,
  verifyTotp,
} from "../../../src/auth/totp/totp.js";

describe("generateSecret", () => {
  it("retourne une chaîne base32 (A-Z, 2-7)", () => {
    const s = generateSecret();
    expect(s).toMatch(/^[A-Z2-7]+$/);
    expect(s.length).toBeGreaterThan(20);
  });
});

describe("generateTotp / verifyTotp", () => {
  const SECRET = "JBSWY3DPEHPK3PXP"; // exemple RFC

  it("round-trip à un instant donné", () => {
    const now = 1_700_000_000;
    const token = generateTotp(SECRET, { now });
    expect(token).toMatch(/^\d{6}$/);
    expect(verifyTotp(SECRET, token, { now })).toBe(true);
  });

  it("verify accepte token de la fenêtre -1 (drift léger)", () => {
    const now = 1_700_000_000;
    const previous = generateTotp(SECRET, { now: now - 30 });
    expect(verifyTotp(SECRET, previous, { now })).toBe(true);
  });

  it("verify rejette un token trop ancien (>1 fenêtre)", () => {
    const now = 1_700_000_000;
    const old = generateTotp(SECRET, { now: now - 120 });
    expect(verifyTotp(SECRET, old, { now })).toBe(false);
  });

  it("verify rejette token mal formé", () => {
    expect(verifyTotp(SECRET, "abcdef")).toBe(false);
    expect(verifyTotp(SECRET, "12345")).toBe(false);
    expect(verifyTotp(SECRET, "1234567")).toBe(false);
  });

  it("token diffère entre 2 secrets", () => {
    const t1 = generateTotp("AAAAAAAA", { now: 1_700_000_000 });
    const t2 = generateTotp("BBBBBBBB", { now: 1_700_000_000 });
    expect(t1).not.toBe(t2);
  });

  it("RFC 6238 test vector — HMAC-SHA1, secret '12345678901234567890', t=59 → 287082", () => {
    // Secret base32 de "12345678901234567890" UTF-8
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // gitleaks:allow
    expect(generateTotp(secret, { now: 59 })).toBe("287082");
  });
});

describe("enrollUri", () => {
  it("retourne un URI otpauth:// valide", () => {
    const uri = enrollUri({
      secretBase32: "JBSWY3DPEHPK3PXP",
      accountName: "test@example.com",
      issuer: "Praxia",
    });
    expect(uri).toMatch(/^otpauth:\/\/totp\//);
    expect(uri).toContain("secret=JBSWY3DPEHPK3PXP");
    expect(uri).toContain("issuer=Praxia");
    expect(uri).toContain("algorithm=SHA1");
    expect(uri).toContain("period=30");
  });
});

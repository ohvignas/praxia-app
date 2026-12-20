import { describe, expect, it } from "vitest";

import { generateBackupCodes, verifyBackupCode } from "../../../src/auth/totp/backup-codes.js";

describe("generateBackupCodes", () => {
  it("génère 10 codes par défaut + hash SHA-256 64 chars", () => {
    const codes = generateBackupCodes();
    expect(codes).toHaveLength(10);
    for (const c of codes) {
      expect(c.code).toMatch(/^[a-f0-9]+$/);
      expect(c.hash).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it("génère N codes si demandé", () => {
    expect(generateBackupCodes(5)).toHaveLength(5);
  });

  it("tous les codes sont uniques", () => {
    const codes = generateBackupCodes(20);
    const set = new Set(codes.map((c) => c.code));
    expect(set.size).toBe(20);
  });
});

describe("verifyBackupCode", () => {
  it("retourne matched=true + hashUsed pour un code valide", () => {
    const codes = generateBackupCodes(3);
    const hashes = codes.map((c) => c.hash);
    const r = verifyBackupCode(codes[1]!.code, hashes);
    expect(r.matched).toBe(true);
    if (r.matched) expect(r.hashUsed).toBe(codes[1]!.hash);
  });

  it("retourne matched=false pour un code inconnu", () => {
    const codes = generateBackupCodes(3);
    const r = verifyBackupCode("0123456789", codes.map((c) => c.hash));
    expect(r.matched).toBe(false);
  });

  it("retourne matched=false si liste de hashes vide", () => {
    expect(verifyBackupCode("abc", []).matched).toBe(false);
  });
});

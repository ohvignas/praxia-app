import { describe, expect, it } from "vitest";

import { hashPassword, verifyPassword } from "../../src/auth/password.js";

describe("hashPassword / verifyPassword", () => {
  it("hash puis verify reconnaît le bon password", () => {
    const h = hashPassword("Tr0ub4dor&3");
    expect(verifyPassword("Tr0ub4dor&3", h)).toBe(true);
  });

  it("rejette un mauvais password", () => {
    const h = hashPassword("correct");
    expect(verifyPassword("wrong", h)).toBe(false);
  });

  it("hash différent à chaque appel (salt aléatoire)", () => {
    expect(hashPassword("same")).not.toBe(hashPassword("same"));
  });

  it("format encodé scrypt$N$r$p$salt$hash", () => {
    const h = hashPassword("x");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(h.split("$")).toHaveLength(6);
  });

  it("verify retourne false sur format corrompu sans throw", () => {
    expect(verifyPassword("x", "garbage")).toBe(false);
    expect(verifyPassword("x", "scrypt$bad")).toBe(false);
  });

  it("rejette un password vide", () => {
    expect(() => hashPassword("")).toThrow(/empty password/);
  });
});

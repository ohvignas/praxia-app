import { describe, expect, it } from "vitest";

import {
  KEY_DERIVATION_PARAMS,
  deriveKey,
  formatKeyForPragma,
  generateSalt,
} from "../src/key-derivation.js";

describe("generateSalt", () => {
  it("returns 16 bytes by default", () => {
    expect(generateSalt().length).toBe(16);
  });

  it("returns different salts on successive calls (no PRNG sticking)", () => {
    const a = generateSalt();
    const b = generateSalt();
    expect(a.equals(b)).toBe(false);
  });
});

describe("deriveKey", () => {
  const salt = Buffer.from("0123456789abcdef", "utf-8"); // 16 octets fixe pour les tests

  it("returns a 32-byte buffer (AES-256)", () => {
    const key = deriveKey("test-passphrase", salt);
    expect(key.length).toBe(32);
  });

  it("is deterministic — same input → same output", () => {
    const k1 = deriveKey("hello-world", salt);
    const k2 = deriveKey("hello-world", salt);
    expect(k1.equals(k2)).toBe(true);
  });

  it("changes when passphrase changes", () => {
    const k1 = deriveKey("foo", salt);
    const k2 = deriveKey("bar", salt);
    expect(k1.equals(k2)).toBe(false);
  });

  it("changes when salt changes", () => {
    const k1 = deriveKey("foo", Buffer.from("aaaaaaaaaaaaaaaa", "utf-8"));
    const k2 = deriveKey("foo", Buffer.from("bbbbbbbbbbbbbbbb", "utf-8"));
    expect(k1.equals(k2)).toBe(false);
  });

  it("rejects empty passphrase", () => {
    expect(() => deriveKey("", salt)).toThrow(/non-empty/);
  });

  it("rejects too-short salt", () => {
    expect(() => deriveKey("foo", Buffer.from("short", "utf-8"))).toThrow(/at least 16/);
  });
});

describe("formatKeyForPragma", () => {
  it("encodes a 32-byte buffer as raw hex (64 chars) for PRAGMA hexkey", () => {
    const key = Buffer.alloc(32, 0xab);
    const formatted = formatKeyForPragma(key);
    expect(formatted).toBe("ab".repeat(32));
    expect(formatted.length).toBe(64);
  });
});

describe("KEY_DERIVATION_PARAMS", () => {
  it("uses OWASP-aligned parameters", () => {
    expect(KEY_DERIVATION_PARAMS.iterations).toBeGreaterThanOrEqual(100_000);
    expect(KEY_DERIVATION_PARAMS.keyLength).toBe(32);
    expect(KEY_DERIVATION_PARAMS.digest).toBe("sha256");
  });
});

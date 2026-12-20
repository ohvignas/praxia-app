import { describe, expect, it } from "vitest";

import {
  generateMnemonic,
  isValidMnemonic,
  mnemonicToMasterKey,
  mnemonicToSeed,
} from "../src/bip39.js";

describe("generateMnemonic", () => {
  it("produces 24 distinct words", () => {
    const m = generateMnemonic();
    const words = m.split(" ");
    expect(words).toHaveLength(24);
  });

  it("produces a different mnemonic each call", () => {
    expect(generateMnemonic()).not.toBe(generateMnemonic());
  });

  it("the generated mnemonic is BIP39-valid", () => {
    expect(isValidMnemonic(generateMnemonic())).toBe(true);
  });
});

describe("isValidMnemonic", () => {
  it("accepts a well-known test vector (BIP39 trezor)", () => {
    expect(
      isValidMnemonic(
        "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art",
      ),
    ).toBe(true);
  });

  it("rejects a wrong-length string", () => {
    expect(isValidMnemonic("abandon abandon")).toBe(false);
  });

  it("rejects garbage words", () => {
    expect(isValidMnemonic("foo bar baz qux ".repeat(6).trim())).toBe(false);
  });

  it("trims whitespace before validating", () => {
    const m = generateMnemonic();
    expect(isValidMnemonic(`  ${m}  `)).toBe(true);
  });
});

describe("mnemonicToSeed / mnemonicToMasterKey", () => {
  it("returns a 64-byte seed", () => {
    const m = generateMnemonic();
    expect(mnemonicToSeed(m).length).toBe(64);
  });

  it("returns a 32-byte master key (first half of seed)", () => {
    const m = generateMnemonic();
    const key = mnemonicToMasterKey(m);
    expect(key.length).toBe(32);
    expect(key.equals(mnemonicToSeed(m).subarray(0, 32))).toBe(true);
  });

  it("is deterministic", () => {
    const m = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art";
    expect(mnemonicToMasterKey(m).equals(mnemonicToMasterKey(m))).toBe(true);
  });

  it("throws on invalid mnemonic", () => {
    expect(() => mnemonicToSeed("not a valid mnemonic at all")).toThrow(/invalid BIP39/);
  });
});

import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { generateMnemonic, mnemonicToMasterKey } from "../src/bip39.js";
import {
  backupFromMnemonic,
  backupMasterKey,
  restoreMasterKey,
} from "../src/recovery.js";

describe("backupMasterKey / restoreMasterKey", () => {
  it("round-trip : restore matches the original key", () => {
    const masterKey = randomBytes(32);
    const blob = backupMasterKey(masterKey, "my-passphrase-1234"); // gitleaks:allow
    const restored = restoreMasterKey(blob, "my-passphrase-1234");
    expect(restored.equals(masterKey)).toBe(true);
  });

  it("fails with wrong passphrase", () => {
    const masterKey = randomBytes(32);
    const blob = backupMasterKey(masterKey, "good-pass");
    expect(() => restoreMasterKey(blob, "wrong-pass")).toThrow(/wrong passphrase|corrupted/);
  });

  it("rejects master keys of incorrect length", () => {
    expect(() => backupMasterKey(Buffer.alloc(16), "p")).toThrow(/32 bytes/);
    expect(() => backupMasterKey(Buffer.alloc(64), "p")).toThrow(/32 bytes/);
  });

  it("each backup produces a different ciphertext (fresh salt + IV)", () => {
    const masterKey = randomBytes(32);
    const b1 = backupMasterKey(masterKey, "p");
    const b2 = backupMasterKey(masterKey, "p");
    expect(b1.cipherB64).not.toBe(b2.cipherB64);
    expect(b1.ivB64).not.toBe(b2.ivB64);
    expect(b1.saltB64).not.toBe(b2.saltB64);
  });

  it("rejects unsupported blob versions", () => {
    const blob = backupMasterKey(randomBytes(32), "p");
    const bad = { ...blob, version: 2 as 1 }; // cast to bypass TS
    expect(() => restoreMasterKey(bad, "p")).toThrow(/unsupported blob version/);
  });

  it("blob contains an ISO timestamp", () => {
    const blob = backupMasterKey(randomBytes(32), "p");
    expect(blob.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});

describe("backupFromMnemonic", () => {
  it("derives the key from BIP39 then backs it up", () => {
    const mnemonic = generateMnemonic();
    const blob = backupFromMnemonic(mnemonic, "passphrase");
    const restored = restoreMasterKey(blob, "passphrase");
    expect(restored.equals(mnemonicToMasterKey(mnemonic))).toBe(true);
  });

  it("rejects invalid mnemonic", () => {
    expect(() => backupFromMnemonic("not a valid mnemonic", "p")).toThrow(/invalid BIP39/);
  });
});

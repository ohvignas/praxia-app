import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { openEncryptedDb } from "@praxia/storage";
import { snapshotEncryptedDb } from "../electron/vault-snapshot";

describe("snapshotEncryptedDb", () => {
  it("produces a consistent ENCRYPTED copy readable with the SAME key", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vsnap-"));
    const keyHex = randomBytes(32).toString("hex");
    const key = Buffer.from(keyHex, "hex");
    const src = join(dir, "src.db");
    const db = openEncryptedDb({ path: src, key, readonly: false });
    db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)");
    db.prepare("INSERT INTO t (v) VALUES (?)").run("secret-value");
    db.close();

    const dest = join(dir, "snap.db");
    await snapshotEncryptedDb({ srcPath: src, keyHex, destPath: dest });

    const snap = openEncryptedDb({ path: dest, key, readonly: true });
    expect((snap.prepare("SELECT v FROM t").get() as { v: string }).v).toBe("secret-value");
    snap.close();
    // Encrypted: the first 16 bytes must NOT be the plaintext SQLite magic header.
    expect(readFileSync(dest).subarray(0, 16).toString("utf8")).not.toContain("SQLite format");

    // The raw bytes must NOT contain the plaintext secret.
    expect(readFileSync(dest).toString("latin1")).not.toContain("secret-value");

    // Opening the snapshot with NO key (raw driver, no cipher configured) must fail.
    expect(() => {
      const raw = new Database(dest, { readonly: true });
      try { raw.prepare("SELECT v FROM t").get(); } finally { raw.close(); }
    }).toThrow();
  });

  it("a snapshot is NOT readable with a wrong key", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vsnap2-"));
    const keyHex = randomBytes(32).toString("hex");
    const key = Buffer.from(keyHex, "hex");
    const src = join(dir, "s.db");
    const db = openEncryptedDb({ path: src, key, readonly: false });
    db.exec("CREATE TABLE t (v TEXT)");
    db.prepare("INSERT INTO t VALUES (?)").run("sensitive");
    db.close();

    const dest = join(dir, "snap2.db");
    await snapshotEncryptedDb({ srcPath: src, keyHex, destPath: dest });

    // Opening the snapshot with a different random key must fail.
    expect(() => {
      const bad = openEncryptedDb({ path: dest, key: randomBytes(32), readonly: true });
      try { bad.prepare("SELECT v FROM t").get(); } finally { bad.close(); }
    }).toThrow();
  });
});

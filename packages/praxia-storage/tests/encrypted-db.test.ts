import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  PraxiaEncryptionError,
  createEncryptedDb,
  deriveKey,
  openEncryptedDb,
  rekey,
} from "../src/index.js";

const salt = Buffer.from("test-salt-1234567", "utf-8").subarray(0, 16);

let tmp: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "praxia-storage-"));
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe("createEncryptedDb + openEncryptedDb", () => {
  it("creates a new DB, writes, closes, reopens with correct key", () => {
    const path = join(tmp, "good.db");
    const key = deriveKey("right-passphrase", salt);

    const db1 = createEncryptedDb({ path, key });
    db1.exec("CREATE TABLE t (id INTEGER, v TEXT)");
    db1.prepare("INSERT INTO t (id, v) VALUES (?, ?)").run(1, "secret-payload");
    db1.close();

    const db2 = openEncryptedDb({ path, key });
    const row = db2.prepare("SELECT v FROM t WHERE id = ?").get(1) as { v: string };
    expect(row.v).toBe("secret-payload");
    db2.close();
  });

  it("refuses to reopen with wrong key (PraxiaEncryptionError)", () => {
    const path = join(tmp, "wrong-key.db");
    const goodKey = deriveKey("good", salt);
    const badKey = deriveKey("bad", salt);

    const db = createEncryptedDb({ path, key: goodKey });
    db.exec("CREATE TABLE t (id INTEGER)");
    db.close();

    expect(() => openEncryptedDb({ path, key: badKey })).toThrow(PraxiaEncryptionError);
  });

  it("refuses to overwrite an existing file in createEncryptedDb", () => {
    const path = join(tmp, "existing.db");
    const key = deriveKey("k", salt);
    createEncryptedDb({ path, key }).close();
    expect(() => createEncryptedDb({ path, key })).toThrow(/already exists/);
  });
});

describe("forensic check — encrypted bytes are NOT readable", () => {
  it("no plaintext appears in the DB file after writes", () => {
    const path = join(tmp, "forensic.db");
    const key = deriveKey("p4ssphr4se", salt);
    const db = createEncryptedDb({ path, key });
    db.exec("CREATE TABLE secrets (data TEXT)");
    const marker = "SUPER_SECRET_MARKER_PII_DUPONT_42";
    db.prepare("INSERT INTO secrets (data) VALUES (?)").run(marker);
    db.close();

    const buf = readFileSync(path);
    // Convertir en string en gardant les caractères imprimables
    const asString = buf.toString("binary");
    expect(asString).not.toContain(marker);
    // Header SQLCipher v4 ne contient PAS "SQLite format 3" (signature plain SQLite)
    expect(asString).not.toContain("SQLite format 3");
  });
});

describe("rekey — rotation de clé", () => {
  it("can re-encrypt a DB with a new key", () => {
    const path = join(tmp, "rekey.db");
    const oldKey = deriveKey("old-pass", salt);
    const newKey = deriveKey("new-pass", salt);

    const db = createEncryptedDb({ path, key: oldKey });
    db.exec("CREATE TABLE t (id INTEGER)");
    db.prepare("INSERT INTO t VALUES (?)").run(42);
    rekey(db, newKey);
    db.close();

    // Avec la nouvelle clé : OK
    const dbNew = openEncryptedDb({ path, key: newKey });
    const row = dbNew.prepare("SELECT id FROM t").get() as { id: number };
    expect(row.id).toBe(42);
    dbNew.close();

    // Avec l'ancienne : KO
    expect(() => openEncryptedDb({ path, key: oldKey })).toThrow(PraxiaEncryptionError);
  });
});

describe("fail-secure — pas de fallback non chiffré", () => {
  it("opening a PLAIN SQLite file with openEncryptedDb fails", async () => {
    // Crée une DB plain (sans key)
    const Database = (await import("better-sqlite3-multiple-ciphers")).default;
    const path = join(tmp, "plain.db");
    const plainDb = new Database(path);
    plainDb.exec("CREATE TABLE t (id INTEGER)");
    plainDb.close();

    // Essai d'ouvrir avec une clé alors que la DB est plain → erreur
    const key = deriveKey("whatever", salt);
    expect(() => openEncryptedDb({ path, key })).toThrow(PraxiaEncryptionError);
  });
});

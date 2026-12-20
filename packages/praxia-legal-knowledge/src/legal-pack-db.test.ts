import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  openLegalPackDb,
  resolveLegalPackKeyHex,
  isPlaintextSqlite,
  LegalPackKeyError,
} from "./legal-pack-db.js";

const KEY_HEX = "a".repeat(64); // 32 octets
const WRONG_KEY = "b".repeat(64);

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "legal-pack-db-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Écrit une DB chiffrée minimale avec une table `t(v TEXT)` et une ligne. */
function writeEncrypted(path: string, keyHex: string): void {
  const db = new Database(path);
  db.pragma("cipher='sqlcipher'");
  db.pragma(`hexkey='${keyHex}'`);
  db.exec("CREATE TABLE t (v TEXT); INSERT INTO t (v) VALUES ('hello');");
  db.close();
}

/** Écrit une DB plaintext (aucune clé). */
function writePlaintext(path: string): void {
  const db = new Database(path);
  db.exec("CREATE TABLE t (v TEXT); INSERT INTO t (v) VALUES ('plain');");
  db.close();
}

describe("openLegalPackDb", () => {
  it("ouvre une DB chiffrée avec la bonne clé et lit les lignes", () => {
    const path = join(dir, "enc.sqlite");
    writeEncrypted(path, KEY_HEX);
    const db = openLegalPackDb(path, { readonly: true, keyHex: KEY_HEX });
    expect(db).not.toBeNull();
    try {
      const row = db!.prepare("SELECT v FROM t").get() as { v: string };
      expect(row.v).toBe("hello");
    } finally {
      db!.close();
    }
  });

  it("lit la clé depuis PRAXIA_DB_KEY quand keyHex est omis", () => {
    const path = join(dir, "enc.sqlite");
    writeEncrypted(path, KEY_HEX);
    const prev = process.env.PRAXIA_DB_KEY;
    process.env.PRAXIA_DB_KEY = KEY_HEX;
    try {
      const db = openLegalPackDb(path); // readonly défaut true, clé via env
      expect(db).not.toBeNull();
      expect((db!.prepare("SELECT v FROM t").get() as { v: string }).v).toBe("hello");
      db!.close();
    } finally {
      if (prev !== undefined) process.env.PRAXIA_DB_KEY = prev;
      else delete process.env.PRAXIA_DB_KEY;
    }
  });

  it("retourne null (fail-safe, pas de throw) avec une mauvaise clé", () => {
    const path = join(dir, "enc.sqlite");
    writeEncrypted(path, KEY_HEX);
    expect(openLegalPackDb(path, { readonly: true, keyHex: WRONG_KEY })).toBeNull();
  });

  it("retourne null en lisant un fichier plaintext avec une clé", () => {
    const path = join(dir, "plain.sqlite");
    writePlaintext(path);
    expect(openLegalPackDb(path, { readonly: true, keyHex: KEY_HEX })).toBeNull();
  });

  it("retourne null si le fichier est absent (pas de throw)", () => {
    expect(openLegalPackDb(join(dir, "missing.sqlite"), { keyHex: KEY_HEX })).toBeNull();
  });

  it("retourne null si la clé est absente (env vide, pas d'override)", () => {
    const path = join(dir, "enc.sqlite");
    writeEncrypted(path, KEY_HEX);
    const prev = process.env.PRAXIA_DB_KEY;
    delete process.env.PRAXIA_DB_KEY;
    try {
      expect(openLegalPackDb(path)).toBeNull();
    } finally {
      if (prev !== undefined) process.env.PRAXIA_DB_KEY = prev;
    }
  });
});

describe("resolveLegalPackKeyHex", () => {
  it("retourne null si aucune clé (env absente, pas d'override)", () => {
    const prev = process.env.PRAXIA_DB_KEY;
    delete process.env.PRAXIA_DB_KEY;
    try {
      expect(resolveLegalPackKeyHex()).toBeNull();
    } finally {
      if (prev !== undefined) process.env.PRAXIA_DB_KEY = prev;
    }
  });

  it("throw si la clé est présente mais mal formée (longueur != 64)", () => {
    expect(() => resolveLegalPackKeyHex("deadbeef")).toThrow(LegalPackKeyError);
  });

  it("retourne la clé hex valide passée en override", () => {
    expect(resolveLegalPackKeyHex(KEY_HEX)).toBe(KEY_HEX);
  });
});

describe("isPlaintextSqlite", () => {
  it("true pour un fichier plaintext, false pour un chiffré", () => {
    const plain = join(dir, "p.sqlite");
    const enc = join(dir, "e.sqlite");
    writePlaintext(plain);
    writeEncrypted(enc, KEY_HEX);
    expect(isPlaintextSqlite(plain)).toBe(true);
    expect(isPlaintextSqlite(enc)).toBe(false);
  });
});

import { encryptLegalPackDbInPlace } from "./legal-pack-db.js";

describe("encryptLegalPackDbInPlace", () => {
  it("ré-encode un index plaintext et le rend lisible avec la clé", () => {
    const path = join(dir, "search.sqlite");
    writePlaintext(path); // table t(v) avec 'plain'
    expect(isPlaintextSqlite(path)).toBe(true);

    encryptLegalPackDbInPlace(path, KEY_HEX);

    expect(isPlaintextSqlite(path)).toBe(false);
    const db = openLegalPackDb(path, { readonly: true, keyHex: KEY_HEX });
    expect(db).not.toBeNull();
    try {
      const row = db!.prepare("SELECT v FROM t").get() as { v: string };
      expect(row.v).toBe("plain");
    } finally {
      db!.close();
    }
  });

  it("est idempotent : un 2e appel sur la DB déjà chiffrée est un no-op", () => {
    const path = join(dir, "search.sqlite");
    writePlaintext(path);
    encryptLegalPackDbInPlace(path, KEY_HEX);
    // 2e appel : ne doit pas throw, garde la donnée lisible.
    encryptLegalPackDbInPlace(path, KEY_HEX);
    const db = openLegalPackDb(path, { readonly: true, keyHex: KEY_HEX });
    expect(db).not.toBeNull();
    try {
      expect((db!.prepare("SELECT v FROM t").get() as { v: string }).v).toBe("plain");
    } finally {
      db!.close();
    }
  });

  it("throw (LegalPackKeyError) si la DB est chiffrée avec une AUTRE clé (jamais wiper)", () => {
    const path = join(dir, "search.sqlite");
    writeEncrypted(path, KEY_HEX);
    expect(() => encryptLegalPackDbInPlace(path, WRONG_KEY)).toThrow(LegalPackKeyError);
  });

  it("préserve un index FTS5 external-content (recherche toujours fonctionnelle)", () => {
    const path = join(dir, "search.sqlite");
    const db = new Database(path);
    db.exec(`
      CREATE TABLE legal_chunks (rowid INTEGER PRIMARY KEY, id TEXT, title TEXT, citation TEXT, text TEXT);
      CREATE VIRTUAL TABLE legal_chunks_fts USING fts5(title, citation, text, content='legal_chunks', content_rowid='rowid');
    `);
    const info = db
      .prepare("INSERT INTO legal_chunks (id, title, citation, text) VALUES ('x','T','C','rupture conventionnelle')")
      .run();
    db.prepare("INSERT INTO legal_chunks_fts (rowid, title, citation, text) VALUES (?,?,?,?)")
      .run(Number(info.lastInsertRowid), "T", "C", "rupture conventionnelle");
    db.close();

    encryptLegalPackDbInPlace(path, KEY_HEX);

    const enc = openLegalPackDb(path, { readonly: true, keyHex: KEY_HEX });
    expect(enc).not.toBeNull();
    try {
      const rows = enc!
        .prepare("SELECT c.id AS id FROM legal_chunks_fts f JOIN legal_chunks c ON c.rowid=f.rowid WHERE legal_chunks_fts MATCH ?")
        .all("rupture") as Array<{ id: string }>;
      expect(rows.map((r) => r.id)).toContain("x");
    } finally {
      enc!.close();
    }
  });
});

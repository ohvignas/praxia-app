import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { searchLegalLibrary } from "./legal-search.js";

const KEY_HEX = "c".repeat(64);

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "legal-search-enc-"));
});
afterEach(async () => {
  delete process.env.PRAXIA_DB_KEY;
  await rm(dir, { recursive: true, force: true });
});

/**
 * Construit un search.sqlite CHIFFRÉ (external-content : legal_chunks + FTS5
 * content-backed) avec une ligne contenant `text`. Schéma identique à
 * createLegalSearchSqlite (search-sqlite.ts) mais ouvert avec la clé.
 */
function buildEncryptedIndex(): string {
  const path = join(dir, "search.sqlite");
  const db = new Database(path);
  db.pragma("cipher='sqlcipher'");
  db.pragma(`hexkey='${KEY_HEX}'`);
  db.exec(`
    CREATE TABLE legal_chunks (
      rowid INTEGER PRIMARY KEY,
      id TEXT NOT NULL, documentId TEXT NOT NULL, title TEXT, sourceId TEXT, sourceKind TEXT,
      jurisdictionId TEXT, citation TEXT, url TEXT, codeTitle TEXT, effectiveDate TEXT,
      articleNumber TEXT, decisionNumber TEXT, text TEXT
    );
    CREATE VIRTUAL TABLE legal_chunks_fts USING fts5(
      title, citation, text,
      content = 'legal_chunks', content_rowid = 'rowid',
      prefix = '2 3 4', tokenize = 'unicode61 remove_diacritics 2'
    );
  `);
  const info = db
    .prepare(
      `INSERT INTO legal_chunks (id, documentId, title, sourceId, sourceKind, jurisdictionId, citation, url, codeTitle, effectiveDate, articleNumber, decisionNumber, text)
       VALUES (@id, @documentId, @title, @sourceId, @sourceKind, @jurisdictionId, @citation, @url, @codeTitle, @effectiveDate, @articleNumber, @decisionNumber, @text)`,
    )
    .run({
      id: "ch1", documentId: "doc1", title: "Rupture conventionnelle", sourceId: "fr",
      sourceKind: "statute", jurisdictionId: "FR", citation: "L1237-11",
      url: "https://example.test/L1237-11", codeTitle: "Code du travail",
      effectiveDate: null, articleNumber: "L1237-11", decisionNumber: null,
      text: "La rupture conventionnelle resulte d'une convention entre l'employeur et le salarie.",
    });
  db.prepare(
    "INSERT INTO legal_chunks_fts (rowid, title, citation, text) VALUES (@rowid, @title, @citation, @text)",
  ).run({
    rowid: Number(info.lastInsertRowid),
    title: "Rupture conventionnelle",
    citation: "L1237-11",
    text: "La rupture conventionnelle resulte d'une convention entre l'employeur et le salarie.",
  });
  db.close();
  return path;
}

describe("searchLegalLibrary (chiffré)", () => {
  it("lit un index chiffré quand PRAXIA_DB_KEY est posée", async () => {
    buildEncryptedIndex();
    process.env.PRAXIA_DB_KEY = KEY_HEX;
    const hits = await searchLegalLibrary({ packDir: dir, query: "rupture conventionnelle", limit: 5 });
    expect(hits.map((h) => h.id)).toContain("ch1");
  });

  it("retourne [] proprement (pas de throw) quand la clé est absente", async () => {
    buildEncryptedIndex();
    delete process.env.PRAXIA_DB_KEY;
    const hits = await searchLegalLibrary({ packDir: dir, query: "rupture conventionnelle", limit: 5 });
    expect(hits).toEqual([]);
  });

  it("retourne [] proprement quand la clé est fausse", async () => {
    buildEncryptedIndex();
    process.env.PRAXIA_DB_KEY = "f".repeat(64);
    const hits = await searchLegalLibrary({ packDir: dir, query: "rupture conventionnelle", limit: 5 });
    expect(hits).toEqual([]);
  });

  it("lookupByArticleRef chiffré : remonte l'article exact", async () => {
    buildEncryptedIndex();
    process.env.PRAXIA_DB_KEY = KEY_HEX;
    const hits = await searchLegalLibrary({ packDir: dir, query: "L1237-11", limit: 5 });
    expect(hits.some((h) => h.id === "ch1")).toBe(true);
  });
});

/**
 * Régression Décision transverse §3 : un vieil install avec `legal.sqlite`
 * PLAINTEXT (loi publique, pré-chiffrement) doit TOUJOURS renvoyer des hits —
 * `searchLegacyLegalSqlite` n'est PAS routé par le helper chiffré.
 */
describe("searchLegalLibrary (legacy legal.sqlite plaintext, non chiffré)", () => {
  /**
   * Construit un `legal.sqlite` LEGACY plaintext (all-in-FTS, bodies gzip) — le
   * schéma exact attendu par `searchLegacyLegalSqlite` (cf. writeLegacyLegalSqlite
   * dans tests/legacy-legal-sqlite.test.ts : legal_chunks + text_gzip BLOB +
   * legal_chunks_fts contentless). AUCUNE clé n'est posée (plaintext volontaire).
   */
  function buildLegacyPlaintext(): string {
    const path = join(dir, "legal.sqlite");
    const db = new Database(path); // PAS de PRAGMA cipher/hexkey : plaintext volontaire
    try {
      db.exec(`
        CREATE TABLE legal_chunks (
          id TEXT NOT NULL,
          title TEXT NOT NULL,
          source_id TEXT NOT NULL,
          source_kind TEXT NOT NULL,
          jurisdiction_id TEXT NOT NULL,
          citation TEXT NOT NULL,
          url TEXT NOT NULL,
          language TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          text_gzip BLOB NOT NULL
        );
        CREATE VIRTUAL TABLE legal_chunks_fts USING fts5(title, citation, text, content='');
      `);
      const text =
        "La rupture conventionnelle resulte d'une convention entre l'employeur et le salarie.";
      db.prepare(
        `INSERT INTO legal_chunks (rowid, id, title, source_id, source_kind, jurisdiction_id, citation, url, language, updated_at, text_gzip)
         VALUES (@rowid, @id, @title, @sourceId, @sourceKind, @jurisdictionId, @citation, @url, 'fra', '2026-01-01', @textGzip)`,
      ).run({
        rowid: 1,
        id: "trav-l1237-11",
        title: "Code du travail - Article L1237-11",
        sourceId: "legi",
        sourceKind: "statute",
        jurisdictionId: "FR",
        citation: "Code du travail, art. L1237-11",
        url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000028650462",
        textGzip: gzipSync(Buffer.from(text, "utf8")),
      });
      db.prepare(
        "INSERT INTO legal_chunks_fts (rowid, title, citation, text) VALUES (@rowid, @title, @citation, @text)",
      ).run({
        rowid: 1,
        title: "Code du travail - Article L1237-11",
        citation: "Code du travail, art. L1237-11",
        text,
      });
    } finally {
      db.close();
    }
    return path;
  }

  it("renvoie des hits sur un legal.sqlite plaintext SANS PRAXIA_DB_KEY", async () => {
    buildLegacyPlaintext();
    delete process.env.PRAXIA_DB_KEY; // pas de clé : le legacy ne doit PAS en exiger
    const hits = await searchLegalLibrary({ packDir: dir, query: "rupture conventionnelle", limit: 5 });
    expect(hits.length).toBeGreaterThan(0);
  });

  it("renvoie des hits sur un legal.sqlite plaintext MÊME avec une clé posée", async () => {
    buildLegacyPlaintext();
    process.env.PRAXIA_DB_KEY = KEY_HEX; // clé présente mais inutile pour le legacy
    const hits = await searchLegalLibrary({ packDir: dir, query: "rupture conventionnelle", limit: 5 });
    expect(hits.length).toBeGreaterThan(0);
  });
});

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ensureLegalLibraryStatsSidecar, readLegalLibraryStats } from "../src/library-stats.js";

const KEY_HEX = "d".repeat(64);

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "library-stats-enc-"));
});
afterEach(async () => {
  delete process.env.PRAXIA_DB_KEY;
  await rm(dir, { recursive: true, force: true });
});

function buildEncryptedCore(): void {
  const path = join(dir, "search.sqlite");
  const db = new Database(path);
  db.pragma("cipher='sqlcipher'");
  db.pragma(`hexkey='${KEY_HEX}'`);
  db.exec(`
    CREATE TABLE legal_chunks (
      rowid INTEGER PRIMARY KEY, id TEXT, documentId TEXT, title TEXT, sourceId TEXT,
      sourceKind TEXT, jurisdictionId TEXT, citation TEXT, url TEXT, codeTitle TEXT,
      effectiveDate TEXT, articleNumber TEXT, decisionNumber TEXT, text TEXT
    );
    CREATE VIRTUAL TABLE legal_chunks_fts USING fts5(
      title, citation, text, content='legal_chunks', content_rowid='rowid'
    );
  `);
  db.prepare(
    "INSERT INTO legal_chunks (id, documentId, sourceKind) VALUES ('a','d1','statute'),('b','d2','statute'),('c','d3','regulation')",
  ).run();
  db.close();
}

describe("ensureLegalLibraryStatsSidecar (chiffré)", () => {
  it("compte les documents distincts par sourceKind sur un index chiffré", async () => {
    buildEncryptedCore();
    await writeFile(join(dir, "manifest.json"), JSON.stringify({ version: "2026.06.24" }), "utf8");
    process.env.PRAXIA_DB_KEY = KEY_HEX;
    await ensureLegalLibraryStatsSidecar(dir);
    const stats = await readLegalLibraryStats(dir);
    expect(stats?.documentsBySourceKind).toEqual({ statute: 2, regulation: 1 });
    expect(stats?.totalDocuments).toBe(3);
  });
});

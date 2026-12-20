import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3-multiple-ciphers";
import { describe, expect, it } from "vitest";

import { createLegalSearchSqlite } from "./search-sqlite.js";

const KEY = "a".repeat(64);

function row(id: string, text: string) {
  return {
    id,
    documentId: "d" + id,
    title: "t",
    sourceId: "s",
    sourceKind: "statute",
    jurisdictionId: "FR",
    citation: "c",
    url: "u",
    language: "fr",
    effectiveDate: null,
    updatedAt: "2026-01-01",
    codeTitle: null,
    articleNumber: null,
    decisionNumber: null,
    text,
  } as const;
}

describe("createLegalSearchSqlite encrypted-from-scratch", () => {
  it("writes a ciphertext DB that opens with the key and rejects a plaintext open", () => {
    const dir = mkdtempSync(join(tmpdir(), "praxia-enc-"));
    const dbPath = join(dir, "search.sqlite");

    const writer = createLegalSearchSqlite(dbPath, { hexKey: KEY });
    writer.insert(row("1", "usufruit"));
    writer.finish();

    // Le fichier n'est PAS du SQLite plaintext (en-tête chiffré).
    const header = readFileSync(dbPath).subarray(0, 16).toString("latin1");
    expect(header.startsWith("SQLite format 3")).toBe(false);

    // S'ouvre avec la clé et retrouve la ligne indexée.
    const enc = new Database(dbPath, { readonly: true });
    enc.pragma("cipher='sqlcipher'");
    enc.pragma(`hexkey='${KEY}'`);
    const hit = enc
      .prepare("SELECT rowid FROM legal_chunks_fts WHERE legal_chunks_fts MATCH ?")
      .get("usufruit");
    expect(hit).toBeTruthy();
    enc.close();

    // Ouverture plaintext (sans clé) → échoue (base illisible).
    expect(() => {
      const p = new Database(dbPath, { readonly: true });
      p.pragma("user_version");
      p.prepare("SELECT 1 FROM legal_chunks_fts").get();
    }).toThrow();

    expect(existsSync(dbPath)).toBe(true);
  });
});

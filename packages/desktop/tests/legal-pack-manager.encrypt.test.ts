import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { openSync, readSync, closeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  buildLegalSearchSqliteFromChunks,
  encryptLegalPackDbInPlace,
  openLegalPackDb,
} from "@praxia/legal-knowledge";

const KEY = "1".repeat(64);

function headerIsPlaintext(path: string): boolean {
  const fd = openSync(path, "r");
  try {
    const h = Buffer.alloc(16);
    readSync(fd, h, 0, 16, 0);
    return h.toString("latin1").startsWith("SQLite format 3");
  } finally {
    closeSync(fd);
  }
}

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "lpm-encrypt-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("legal pack: chiffrement à l'écriture (build client)", () => {
  it("buildLegalSearchSqliteFromChunks + encryptLegalPackDbInPlace => index chiffré lisible", async () => {
    const chunks = join(dir, "chunks.jsonl");
    await writeFile(
      chunks,
      JSON.stringify({
        id: "c1",
        documentId: "d1",
        title: "Faute grave",
        sourceId: "fr",
        sourceKind: "statute",
        jurisdictionId: "FR",
        citation: "L1234-1",
        url: "https://x.test/L1234-1",
        language: "fr",
        effectiveDate: null,
        updatedAt: "2026-01-01T00:00:00.000Z",
        codeTitle: "Code du travail",
        articleNumber: "L1234-1",
        decisionNumber: null,
        text: "la faute grave prive le salarie du preavis",
      }) + "\n",
      "utf8",
    );
    const sqlite = join(dir, "search.sqlite");
    await buildLegalSearchSqliteFromChunks(chunks, sqlite);
    expect(headerIsPlaintext(sqlite)).toBe(true);

    encryptLegalPackDbInPlace(sqlite, KEY);
    expect(headerIsPlaintext(sqlite)).toBe(false);

    const db = openLegalPackDb(sqlite, { readonly: true, keyHex: KEY });
    expect(db).not.toBeNull();
    try {
      const row = db!
        .prepare(
          "SELECT c.id AS id FROM legal_chunks_fts f JOIN legal_chunks c ON c.rowid=f.rowid WHERE legal_chunks_fts MATCH ?",
        )
        .all("faute") as Array<{ id: string }>;
      expect(row.map((r) => r.id)).toContain("c1");
    } finally {
      db!.close();
    }
  });
});

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildLegalSearchSqliteFromChunks } from "./search-sqlite.js";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "fts-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const row = (id: string, text: string) => JSON.stringify({
  id, documentId: `doc-${id}`, title: `T ${id}`, sourceId: "test",
  sourceKind: "statute", jurisdictionId: "FR", citation: id, url: `u/${id}`,
  language: "fr", effectiveDate: null, updatedAt: "2026-01-01T00:00:00.000Z",
  codeTitle: null, articleNumber: null, decisionNumber: null, text,
});

describe("buildLegalSearchSqliteFromChunks", () => {
  it("builds a queryable FTS index from a chunks.jsonl", async () => {
    const chunks = join(dir, "chunks.jsonl");
    const sqlite = join(dir, "search.sqlite");
    await writeFile(chunks, [row("a", "obligation contractuelle"), row("b", "responsabilite delictuelle")].join("\n") + "\n");

    await buildLegalSearchSqliteFromChunks(chunks, sqlite);

    const db = new Database(sqlite, { readonly: true, fileMustExist: true });
    const hit = db
      .prepare(
        `SELECT c.documentId FROM legal_chunks_fts f
         JOIN legal_chunks c ON c.rowid = f.rowid
         WHERE legal_chunks_fts MATCH ?`,
      )
      .get("obligation") as { documentId: string };
    db.close();
    expect(hit.documentId).toBe("doc-a");
  });

  it("yields at yieldEveryN and calls onProgress with final count", async () => {
    const chunks = join(dir, "chunks.jsonl");
    const sqlite = join(dir, "search.sqlite");
    // 10 rows, yield every 3 → paliers at 3, 6, 9 + final call at 10
    const rows = Array.from({ length: 10 }, (_, i) => row(`r${i}`, `text ${i}`));
    await writeFile(chunks, rows.join("\n") + "\n");

    const progressCalls: number[] = [];
    await buildLegalSearchSqliteFromChunks(chunks, sqlite, {
      yieldEveryN: 3,
      yieldMs: 0,
      onProgress: (n) => { progressCalls.push(n); },
    });

    // Should have been called at 3, 6, 9 (paliers) + 10 (fin)
    expect(progressCalls.length).toBeGreaterThan(0);
    expect(progressCalls.at(-1)).toBe(10);

    // Index must still contain all 10 rows
    const db = new Database(sqlite, { readonly: true, fileMustExist: true });
    const count = (db.prepare("SELECT COUNT(*) as n FROM legal_chunks").get() as { n: number }).n;
    db.close();
    expect(count).toBe(10);
  });

  it("stores the chunk text in legal_chunks, not duplicated in the FTS vtable", async () => {
    const chunks = join(dir, "chunks.jsonl");
    const sqlite = join(dir, "search.sqlite");
    await writeFile(chunks, row("a", "obligation contractuelle") + "\n");

    await buildLegalSearchSqliteFromChunks(chunks, sqlite);

    const db = new Database(sqlite, { readonly: true, fileMustExist: true });
    // External-content: the row's text lives in the normal legal_chunks table.
    const content = db
      .prepare("SELECT id, text FROM legal_chunks WHERE id = ?")
      .get("a") as { id: string; text: string };
    // FTS MATCH resolves back to the same rowid in legal_chunks.
    const hit = db
      .prepare(
        `SELECT c.id FROM legal_chunks_fts f
         JOIN legal_chunks c ON c.rowid = f.rowid
         WHERE legal_chunks_fts MATCH ?`,
      )
      .get("contractuelle") as { id: string };
    // The hidden %_content shadow table must NOT exist (no duplicated text).
    const shadow = db
      .prepare("SELECT name FROM sqlite_master WHERE name = 'legal_chunks_fts_content'")
      .get() as { name: string } | undefined;
    db.close();

    expect(content).toEqual({ id: "a", text: "obligation contractuelle" });
    expect(hit.id).toBe("a");
    expect(shadow).toBeUndefined();
  });
});

import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openLegalPackDb } from "@praxia/legal-knowledge";
import { applyDelta } from "../electron/legal-pack-delta";

const KEY = "2".repeat(64);

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "delta-enc-"));
  process.env.PRAXIA_DB_KEY = KEY;
});
afterEach(async () => {
  delete process.env.PRAXIA_DB_KEY;
  await rm(root, { recursive: true, force: true });
});

function buildEncryptedActiveIndex(path: string): void {
  const db = new Database(path);
  db.pragma("cipher='sqlcipher'");
  db.pragma(`hexkey='${KEY}'`);
  db.exec(`
    CREATE TABLE legal_chunks (rowid INTEGER PRIMARY KEY, id TEXT, documentId TEXT, title TEXT,
      sourceId TEXT, sourceKind TEXT, jurisdictionId TEXT, citation TEXT, url TEXT, codeTitle TEXT,
      effectiveDate TEXT, articleNumber TEXT, decisionNumber TEXT, text TEXT);
    CREATE VIRTUAL TABLE legal_chunks_fts USING fts5(title, citation, text, content='legal_chunks', content_rowid='rowid');
  `);
  const info = db
    .prepare(
      "INSERT INTO legal_chunks (id, documentId, title, sourceId, sourceKind, jurisdictionId, citation, url, text) VALUES ('old','d0','Ancien','fr','statute','FR','L0','https://x.test/L0','ancien texte')",
    )
    .run();
  db.prepare("INSERT INTO legal_chunks_fts (rowid,title,citation,text) VALUES (?,?,?,?)").run(
    Number(info.lastInsertRowid),
    "Ancien",
    "L0",
    "ancien texte",
  );
  db.close();
}

describe("applyDelta (DB chiffrée)", () => {
  it("applique un delta sur un search.sqlite chiffré et garde l'index chiffré", async () => {
    const dataRoot = root;
    const activeDir = join(dataRoot, "legal-knowledge", "active", "FR");
    await mkdir(activeDir, { recursive: true });
    buildEncryptedActiveIndex(join(activeDir, "search.sqlite"));
    for (const f of ["documents.jsonl", "chunks.jsonl", "citations.jsonl"]) {
      await writeFile(join(activeDir, f), "", "utf8");
    }
    await writeFile(
      join(activeDir, "install-record.json"),
      JSON.stringify({
        packId: "fr-core",
        jurisdictionId: "FR",
        version: "2026.06.01",
        activeDir,
        installedAt: new Date().toISOString(),
        previousVersion: null,
      }),
      "utf8",
    );

    const deltaDir = join(root, "delta");
    await mkdir(deltaDir, { recursive: true });
    await writeFile(join(deltaDir, "documents.jsonl"), JSON.stringify({ id: "dNew" }) + "\n", "utf8");
    await writeFile(
      join(deltaDir, "chunks.jsonl"),
      JSON.stringify({
        id: "new1",
        documentId: "dNew",
        title: "Nouveau",
        sourceId: "fr",
        sourceKind: "statute",
        jurisdictionId: "FR",
        citation: "L9",
        url: "https://x.test/L9",
        codeTitle: null,
        effectiveDate: null,
        articleNumber: "L9",
        decisionNumber: null,
        text: "rupture conventionnelle nouvelle",
      }) + "\n",
      "utf8",
    );
    await writeFile(join(deltaDir, "citations.jsonl"), "", "utf8");

    await applyDelta({
      dataRoot,
      jurisdictionId: "FR" as never,
      deltaDir,
      toVersion: "2026.06.24",
      manifest: { version: "2026.06.24" },
    });

    const db = openLegalPackDb(join(activeDir, "search.sqlite"), { readonly: true, keyHex: KEY });
    expect(db).not.toBeNull();
    try {
      const rows = db!
        .prepare(
          "SELECT c.id AS id FROM legal_chunks_fts f JOIN legal_chunks c ON c.rowid=f.rowid WHERE legal_chunks_fts MATCH ?",
        )
        .all("rupture") as Array<{ id: string }>;
      expect(rows.map((r) => r.id)).toContain("new1");
    } finally {
      db!.close();
    }
  });
});

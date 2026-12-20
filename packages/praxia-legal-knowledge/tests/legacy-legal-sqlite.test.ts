import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, describe, expect, it } from "vitest";

import { searchLegalLibrary } from "../src/legal-search.js";
import { searchLegalPack } from "../src/search-index.js";
import { legalKnowledgeRoot } from "../src/pack-store.js";

// The legacy monolithic pack format actually shipped to users (version
// 2026.05.27.1): a single `legal.sqlite` with a `legal_chunks` table whose
// bodies are gzip-compressed in a `text_gzip` BLOB, plus a CONTENTLESS FTS5
// table `legal_chunks_fts` (only the index, no stored columns). The runtime
// reader must search this format so the already-installed France pack is
// usable by both the library and the Alia agent (they share this engine).
interface LegacyRow {
  readonly id: string;
  readonly title: string;
  readonly sourceId: string;
  readonly sourceKind: string;
  readonly jurisdictionId: string;
  readonly citation: string;
  readonly url: string;
  readonly text: string;
}

const ROWS: readonly LegacyRow[] = [
  {
    id: "civ-1240",
    title: "Code civil - Article 1240",
    sourceId: "legi",
    sourceKind: "statute",
    jurisdictionId: "FR",
    citation: "Code civil, art. 1240",
    url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032041571",
    text: "Tout fait quelconque de l'homme qui cause à autrui un dommage oblige celui par la faute duquel il est arrivé à le réparer.",
  },
  {
    id: "trav-l1232-1",
    title: "Code du travail - Article L1232-1",
    sourceId: "legi",
    sourceKind: "statute",
    jurisdictionId: "FR",
    citation: "Code du travail, art. L1232-1",
    url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006901140",
    text: "Tout licenciement pour motif personnel est justifié par une cause réelle et sérieuse.",
  },
];

let dir: string | undefined;

afterEach(async () => {
  if (dir) {
    await rm(dir, { recursive: true, force: true });
    dir = undefined;
  }
});

function writeLegacyLegalSqlite(packDir: string, rows: readonly LegacyRow[]): void {
  const db = new Database(join(packDir, "legal.sqlite"));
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
    const insChunk = db.prepare(
      `INSERT INTO legal_chunks (rowid, id, title, source_id, source_kind, jurisdiction_id, citation, url, language, updated_at, text_gzip)
       VALUES (@rowid, @id, @title, @sourceId, @sourceKind, @jurisdictionId, @citation, @url, 'fra', '2026-01-01', @textGzip)`,
    );
    const insFts = db.prepare(
      `INSERT INTO legal_chunks_fts (rowid, title, citation, text) VALUES (@rowid, @title, @citation, @text)`,
    );
    rows.forEach((row, index) => {
      const rowid = index + 1;
      insChunk.run({
        rowid,
        id: row.id,
        title: row.title,
        sourceId: row.sourceId,
        sourceKind: row.sourceKind,
        jurisdictionId: row.jurisdictionId,
        citation: row.citation,
        url: row.url,
        textGzip: gzipSync(Buffer.from(row.text, "utf8")),
      });
      insFts.run({ rowid, title: row.title, citation: row.citation, text: row.text });
    });
  } finally {
    db.close();
  }
}

describe("legacy legal.sqlite pack (contentless FTS + gzip blobs)", () => {
  it("searchLegalLibrary returns real hits with decompressed text", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legacy-"));
    writeLegacyLegalSqlite(dir, ROWS);

    const hits = await searchLegalLibrary({ packDir: dir, query: "licenciement", limit: 5 });

    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.citation).toContain("Code du travail");
    expect(hits[0]!.text.toLowerCase()).toContain("licenciement");
    expect(hits[0]!.url).toContain("legifrance");
    expect(hits[0]!.id).toBe("trav-l1232-1");
  });

  it("searchLegalPack routes the agent retrieval to the legacy pack", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legacy-pack-"));
    const packDir = join(legalKnowledgeRoot(dir), "active", "FR");
    await mkdir(packDir, { recursive: true });
    writeLegacyLegalSqlite(packDir, ROWS);

    const hits = await searchLegalPack({ dataRoot: dir, jurisdictionId: "FR", query: "dommage", limit: 5 });

    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.citation).toContain("Code civil");
    expect(hits[0]!.text.toLowerCase()).toContain("dommage");
  });

  it("respects the sourceKinds filter against the legacy pack", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legacy-filter-"));
    writeLegacyLegalSqlite(dir, ROWS);

    const none = await searchLegalLibrary({
      packDir: dir,
      query: "licenciement",
      limit: 5,
      filters: { sourceKinds: ["case_law"] },
    });
    expect(none).toEqual([]);

    const statutes = await searchLegalLibrary({
      packDir: dir,
      query: "licenciement",
      limit: 5,
      filters: { sourceKinds: ["statute"] },
    });
    expect(statutes.length).toBeGreaterThan(0);
  });
});

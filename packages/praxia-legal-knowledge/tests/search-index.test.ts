import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  clearLegalSearchIndexCache,
  encryptLegalPackDbInPlace,
  getLegalSearchIndexCacheStats,
  legalKnowledgeRoot,
  searchLegalPack,
} from "../src/index.js";

const TEST_DB_KEY = "e".repeat(64);

let dir = "";

beforeEach(() => {
  process.env.PRAXIA_DB_KEY = TEST_DB_KEY;
});

afterEach(async () => {
  delete process.env.PRAXIA_DB_KEY;
  if (dir) await rm(dir, { recursive: true, force: true });
  delete process.env.PRAXIA_LEGAL_SEARCH_CACHE_MAX_BYTES;
  clearLegalSearchIndexCache();
  dir = "";
});

describe("legal search index", () => {
  it("returns cited legal chunks from an installed pack", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-search-"));
    const packDir = join(legalKnowledgeRoot(dir), "active", "FR");
    await mkdir(packDir, { recursive: true });
    await writeFile(
      join(packDir, "chunks.jsonl"),
      [
        JSON.stringify({
          id: "fr-code-civil-1103",
          title: "Code civil - Article 1103",
          sourceId: "legifrance",
          jurisdictionId: "FR",
          citation: "Code civil, art. 1103",
          url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
          text: "Les contrats legalement formes tiennent lieu de loi a ceux qui les ont faits.",
        }),
      ].join("\n"),
    );

    const hits = await searchLegalPack({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "force obligatoire contrat",
      limit: 3,
    });

    expect(hits[0]).toMatchObject({ citation: "Code civil, art. 1103", sourceId: "legifrance" });
  });

  it("returns no result when no pack is installed", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-search-"));

    await expect(
      searchLegalPack({ dataRoot: dir, jurisdictionId: "FR", query: "contrat", limit: 3 }),
    ).resolves.toEqual([]);
  });

  it("caches the local legal index and reloads it when the pack artifact changes", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-search-"));
    const packDir = join(legalKnowledgeRoot(dir), "active", "FR");
    await mkdir(packDir, { recursive: true });
    const chunksPath = join(packDir, "chunks.jsonl");
    await writeFile(
      chunksPath,
      `${JSON.stringify({
        id: "fr-code-civil-1103",
        title: "Code civil - Article 1103",
        sourceId: "legifrance",
        jurisdictionId: "FR",
        citation: "Code civil, art. 1103",
        url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
        text: "Contrat et force obligatoire.",
      })}\n`,
    );

    await searchLegalPack({ dataRoot: dir, jurisdictionId: "FR", query: "contrat", limit: 3 });
    await searchLegalPack({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "force obligatoire",
      limit: 3,
    });
    expect(getLegalSearchIndexCacheStats()).toEqual({ entries: 1, loads: 1 });

    await writeFile(
      chunksPath,
      `${JSON.stringify({
        id: "fr-code-civil-1240",
        title: "Code civil - Article 1240",
        sourceId: "legifrance",
        jurisdictionId: "FR",
        citation: "Code civil, art. 1240",
        url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032041571",
        text: "Responsabilite civile delictuelle.",
      })}\n`,
    );

    const hits = await searchLegalPack({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "responsabilite",
      limit: 3,
    });

    expect(hits[0]?.citation).toBe("Code civil, art. 1240");
    expect(getLegalSearchIndexCacheStats()).toEqual({ entries: 1, loads: 2 });
  });

  it("streams large legal indexes without caching the whole pack in memory", async () => {
    process.env.PRAXIA_LEGAL_SEARCH_CACHE_MAX_BYTES = "1";
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-search-"));
    const packDir = join(legalKnowledgeRoot(dir), "active", "FR");
    await mkdir(packDir, { recursive: true });
    await writeFile(
      join(packDir, "chunks.jsonl"),
      [
        JSON.stringify({
          id: "fr-code-civil-1103",
          title: "Code civil - Article 1103",
          sourceId: "legifrance",
          jurisdictionId: "FR",
          citation: "Code civil, art. 1103",
          url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
          text: "Contrat force obligatoire.",
        }),
        JSON.stringify({
          id: "fr-code-commerce-l123",
          title: "Code de commerce - Article L123",
          sourceId: "legifrance",
          jurisdictionId: "FR",
          citation: "Code de commerce, art. L123",
          url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000000000123",
          text: "Societe commerciale.",
        }),
      ].join("\n"),
    );

    const hits = await searchLegalPack({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "contrat obligatoire",
      limit: 1,
    });

    expect(hits).toHaveLength(1);
    expect(hits[0]?.citation).toBe("Code civil, art. 1103");
    expect(getLegalSearchIndexCacheStats()).toEqual({ entries: 0, loads: 0 });
  });

  it("uses the signed SQLite search index when it is installed", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-search-"));
    const packDir = join(legalKnowledgeRoot(dir), "active", "FR");
    await mkdir(packDir, { recursive: true });
    await writeFile(
      join(packDir, "chunks.jsonl"),
      `${JSON.stringify({
        id: "fr-code-commerce-l123",
        title: "Code de commerce - Article L123",
        sourceId: "legifrance",
        jurisdictionId: "FR",
        citation: "Code de commerce, art. L123",
        url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000000000123",
        text: "Hypotheque maritime dans une fixture JSONL conflictuelle.",
      })}\n`,
    );
    writeSqliteSearchIndex(packDir, {
      id: "fr-code-civil-2333-0001",
      documentId: "fr-code-civil-2333",
      title: "Code civil - Article 2333",
      sourceId: "dila-legifrance-open-data",
      sourceKind: "statute",
      jurisdictionId: "FR",
      citation: "Code civil, art. 2333",
      url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000000002333",
      codeTitle: "Code civil",
      effectiveDate: "2020-01-01",
      articleNumber: "2333",
      decisionNumber: null,
      text: "L'hypotheque maritime garantit la creance publiee.",
    });

    const hits = await searchLegalPack({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "hypotheque maritime",
      limit: 3,
    });

    expect(hits.map((hit) => hit.citation)).toEqual(["Code civil, art. 2333"]);
    expect(getLegalSearchIndexCacheStats()).toEqual({ entries: 0, loads: 0 });
  });
});

interface SqliteChunk {
  readonly id: string;
  readonly documentId: string;
  readonly title: string;
  readonly sourceId: string;
  readonly sourceKind: string;
  readonly jurisdictionId: string;
  readonly citation: string;
  readonly url: string;
  readonly codeTitle: string | null;
  readonly effectiveDate: string | null;
  readonly articleNumber: string | null;
  readonly decisionNumber: string | null;
  readonly text: string;
}

function writeSqliteSearchIndex(packDir: string, chunk: SqliteChunk): void {
  const db = new Database(join(packDir, "search.sqlite"));
  try {
    db.exec(`
      CREATE VIRTUAL TABLE legal_chunks_fts USING fts5(
        id,
        documentId,
        title,
        sourceId,
        sourceKind,
        jurisdictionId,
        citation,
        url,
        codeTitle,
        effectiveDate,
        articleNumber,
        decisionNumber,
        text
      )
    `);
    db.prepare(
      `
      INSERT INTO legal_chunks_fts (
        id,
        documentId,
        title,
        sourceId,
        sourceKind,
        jurisdictionId,
        citation,
        url,
        codeTitle,
        effectiveDate,
        articleNumber,
        decisionNumber,
        text
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      chunk.id,
      chunk.documentId,
      chunk.title,
      chunk.sourceId,
      chunk.sourceKind,
      chunk.jurisdictionId,
      chunk.citation,
      chunk.url,
      chunk.codeTitle,
      chunk.effectiveDate,
      chunk.articleNumber,
      chunk.decisionNumber,
      chunk.text,
    );
  } finally {
    db.close();
  }
  encryptLegalPackDbInPlace(join(packDir, "search.sqlite"), TEST_DB_KEY);
}

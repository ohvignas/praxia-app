import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  createLegalSearchSqlite,
  encryptLegalPackDbInPlace,
  searchLegalLibrary,
  type LegalLibrarySearchInput,
  type LegalSourceKind,
} from "../src/index.js";

const TEST_DB_KEY = "e".repeat(64);

let dir = "";

beforeEach(() => {
  process.env.PRAXIA_DB_KEY = TEST_DB_KEY;
});

afterEach(async () => {
  delete process.env.PRAXIA_DB_KEY;
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = "";
});

describe("local legal library search", () => {
  it("returns article snippets for keyword queries", async () => {
    const civilText =
      "Introductory material before the article. Les contrats legalement formes ont force obligatoire entre les parties. Closing material that should not be returned in full.";
    const packDir = await writePack([civilArticle({ text: civilText }), commerceArticle()]);

    const hits = await searchLegalLibrary({
      packDir,
      query: "force obligatoire contrat",
      limit: 3,
    });

    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      id: "fr-code-civil-1103-0001",
      title: "Code civil - Article 1103",
    });
    expect(hits[0]?.text).toContain("force obligatoire");
    expect(hits[0]?.text.length).toBeLessThan(civilText.length);
  });

  it("filters source kinds before returning hits", async () => {
    const packDir = await writePack([
      civilArticle({ id: "fr-code-civil-1240-0001", text: "Responsabilite civile delictuelle." }),
      caseLawDecision({ text: "Responsabilite civile retenue par la Cour de cassation." }),
    ]);

    const hits = await searchLegalLibrary({
      packDir,
      query: "responsabilite civile",
      limit: 5,
      filters: { sourceKinds: ["case_law"] },
    });

    expect(hits.map((hit) => hit.id)).toEqual(["fr-cass-civ-2026-0001"]);
  });

  it("filters code title before returning hits", async () => {
    const packDir = await writePack([
      civilArticle({
        id: "fr-code-civil-1240-0001",
        citation: "Code civil, art. 1240",
        text: "Responsabilite civile.",
      }),
      commerceArticle({ text: "Responsabilite des dirigeants commerciaux." }),
    ]);

    const hits = await searchLegalLibrary({
      packDir,
      query: "responsabilite",
      limit: 5,
      filters: { codeTitle: "Code civil" },
    });

    expect(hits.map((hit) => hit.citation)).toEqual(["Code civil, art. 1240"]);
  });

  it("filters canonical effective date boundaries inclusively", async () => {
    const packDir = await writePack([
      civilArticle({
        id: "fr-code-civil-2015-0001",
        effectiveDate: "2015-12-31",
        text: "Contrat archive.",
      }),
      civilArticle({
        id: "fr-code-civil-2016-0001",
        effectiveDate: "2016-10-01",
        text: "Contrat applicable.",
      }),
      civilArticle({
        id: "fr-code-civil-2020-0001",
        effectiveDate: "2020-01-01",
        text: "Contrat recent.",
      }),
    ]);

    const hits = await searchLegalLibrary({
      packDir,
      query: "contrat",
      limit: 10,
      filters: { fromDate: "2016-10-01", toDate: "2020-01-01" },
    });

    expect(hits.map((hit) => hit.id)).toEqual([
      "fr-code-civil-2016-0001",
      "fr-code-civil-2020-0001",
    ]);
  });

  it("rejects invalid date filters before searching", async () => {
    const packDir = await writePack([civilArticle()]);

    await expect(
      searchLegalLibrary({
        packDir,
        query: "contrat",
        limit: 3,
        filters: { fromDate: "2026-2-1" },
      }),
    ).rejects.toThrow("fromDate must be YYYY-MM-DD");
  });

  it("rejects invalid limits and clamps huge limits", async () => {
    const packDir = await writePack(numberedCivilArticles(150));

    await expect(
      searchLegalLibrary({ packDir, query: "contrat", limit: Number.NaN }),
    ).rejects.toThrow("limit must be a positive integer");
    await expect(searchLegalLibrary({ packDir, query: "contrat", limit: 1.5 })).rejects.toThrow(
      "limit must be a positive integer",
    );

    const hits = await searchLegalLibrary({ packDir, query: "contrat", limit: 10_000 });

    expect(hits).toHaveLength(100);
  });

  it("searches pack-writer-shaped chunk rows with code title and date filters", async () => {
    const packDir = await writePack([
      packWriterChunk({
        codeTitle: "Code civil",
        effectiveDate: "2016-10-01",
        text: "Les contrats legalement formes tiennent lieu de loi.",
      }),
    ]);

    const hits = await searchLegalLibrary({
      packDir,
      query: "contrats",
      limit: 3,
      filters: { codeTitle: "Code civil", fromDate: "2016-01-01", toDate: "2016-12-31" },
    });

    expect(hits.map((hit) => hit.citation)).toEqual(["Code civil, art. 1103"]);
  });

  it("includes citation and URL on results", async () => {
    const packDir = await writePack([civilArticle()]);

    const hits = await searchLegalLibrary({ packDir, query: "article 1103 contrat", limit: 1 });

    expect(hits[0]).toMatchObject({
      citation: "Code civil, art. 1103",
      url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
    });
  });

  it("prioritizes exact legal identifiers over body mentions", async () => {
    const packDir = await writePack([
      civilArticle({
        id: "fr-code-civil-2200-0001",
        documentId: "fr-code-civil-2200",
        title: "Code civil - Article 2200",
        citation: "Code civil, art. 2200",
        articleNumber: "2200",
        text: "Ce texte mentionne l'article 1103 du Code civil sans etre l'article recherche.",
      }),
      civilArticle(),
    ]);

    const hits = await searchLegalLibrary({ packDir, query: "article 1103 code civil", limit: 1 });

    expect(hits.map((hit) => hit.citation)).toEqual(["Code civil, art. 1103"]);
  });

  it("applies filters to SQLite search results", async () => {
    const packDir = await writePack([
      commerceArticle({ text: "Donnee JSONL conflictuelle sans terme recherche." }),
    ]);
    writeSqliteSearchIndex(packDir, [
      civilArticle({
        id: "fr-code-civil-2015-0001",
        effectiveDate: "2015-12-31",
        text: "Contrat archive.",
      }),
      civilArticle({
        id: "fr-code-civil-2016-0001",
        effectiveDate: "2016-10-01",
        text: "Contrat applicable.",
      }),
      commerceArticle({
        id: "fr-code-commerce-2020-0001",
        effectiveDate: "2020-01-01",
        text: "Contrat commercial.",
      }),
    ]);

    const hits = await searchLegalLibrary({
      packDir,
      query: "contrat",
      limit: 5,
      filters: { codeTitle: "Code civil", fromDate: "2016-01-01", sourceKinds: ["statute"] },
    });

    expect(hits.map((hit) => hit.id)).toEqual(["fr-code-civil-2016-0001"]);
  });

  describe.each([
    { format: "all-in-fts", writeIndex: writeSqliteSearchIndex },
    { format: "external-content", writeIndex: writeExternalContentSqliteIndex },
  ])("$format SQLite index", ({ writeIndex }) => {
    it("applies SQLite date filters before rank limit", async () => {
      const oldRows = Array.from({ length: 25 }, (_, index) =>
        civilArticle({
          id: `fr-code-civil-old-${index + 1}-0001`,
          documentId: `fr-code-civil-old-${index + 1}`,
          citation: `Code civil, art. old-${index + 1}`,
          effectiveDate: "2019-12-31",
          text: "Contrat hypotheque maritime hypotheque maritime hypotheque maritime.",
        }),
      );
      const inRangeRow = civilArticle({
        id: "fr-code-civil-2020-0001",
        documentId: "fr-code-civil-2020",
        citation: "Code civil, art. 2020",
        effectiveDate: "2020-01-15",
        text: "Contrat applicable.",
      });
      const packDir = await writePack([
        commerceArticle({ text: "Donnee JSONL conflictuelle sans terme recherche." }),
      ]);
      writeIndex(packDir, [...oldRows, inRangeRow]);

      const hits = await searchLegalLibrary({
        packDir,
        query: "contrat hypotheque maritime",
        limit: 1,
        filters: { fromDate: "2020-01-01", toDate: "2020-12-31" },
      });

      expect(hits.map((hit) => hit.id)).toEqual(["fr-code-civil-2020-0001"]);
    });

    it("prefers search.sqlite over chunks.jsonl when the SQLite index is present", async () => {
      const sqliteChunk = civilArticle({
        id: "fr-code-civil-2333-0001",
        documentId: "fr-code-civil-2333",
        citation: "Code civil, art. 2333",
        text: "L'hypotheque maritime garantit la creance publiee dans le registre.",
      });
      const packDir = await writePack([
        commerceArticle({ text: "Donnee JSONL conflictuelle sans terme recherche." }),
      ]);
      writeIndex(packDir, [sqliteChunk]);

      const hits = await searchLegalLibrary({ packDir, query: "hypotheque maritime", limit: 3 });

      expect(hits.map((hit) => hit.id)).toEqual(["fr-code-civil-2333-0001"]);
      expect(hits[0]).toMatchObject({
        citation: "Code civil, art. 2333",
        url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
      });
    });

    it("ranks without the text column then hydrates text only for the final limit", async () => {
      // 40 candidates all matching the query; only `limit` finals get text.
      const rows = Array.from({ length: 40 }, (_, index) =>
        civilArticle({
          id: `fr-code-civil-rank-${index + 1}-0001`,
          documentId: `fr-code-civil-rank-${index + 1}`,
          citation: `Code civil, art. rank-${index + 1}`,
          text: `Contrat de bail numero ${index + 1} avec clause resolutoire.`,
        }),
      );
      const packDir = await writePack([
        commerceArticle({ text: "Donnee JSONL conflictuelle sans terme recherche." }),
      ]);
      writeIndex(packDir, rows);

      const probe = instrumentPrepare();
      let hits;
      try {
        hits = await searchLegalLibrary({ packDir, query: "contrat bail clause", limit: 5 });
      } finally {
        probe.restore();
      }

      // Contract unchanged: real hydrated hits with a text snippet.
      expect(hits).toHaveLength(5);
      for (const hit of hits) {
        expect(hit.text.toLowerCase()).toContain("contrat");
        expect(hit.id).toMatch(/^fr-code-civil-rank-\d+-0001$/);
      }

      // Step 1 (ranking): a MATCH + ORDER BY rank query that does NOT read `text`.
      const rankCall = probe.calls.find(
        (call) => /\bmatch\b/i.test(call.sql) && /order\s+by\s+rank/i.test(call.sql),
      );
      expect(rankCall).toBeDefined();
      expect(/\btext\b/i.test(rankCall?.sql ?? "")).toBe(false);

      // Step 2 (hydration): a separate query that DOES read `text`, returning
      // exactly `limit` rows (not the whole candidate set).
      const hydrationCall = probe.calls.find(
        (call) => /\btext\b/i.test(call.sql) && !/order\s+by\s+rank/i.test(call.sql),
      );
      expect(hydrationCall).toBeDefined();
      expect(hydrationCall?.rowCount).toBe(5);
    });
  });

  it("falls back to JSONL when SQLite has no search table", async () => {
    const packDir = await writePack([civilArticle({ text: "Contrat depuis JSONL." })]);
    writeSqliteWithoutSearchTable(packDir);

    const hits = await searchLegalLibrary({ packDir, query: "contrat", limit: 3 });

    expect(hits.map((hit) => hit.id)).toEqual(["fr-code-civil-1103-0001"]);
  });

  it("rejects malformed SQLite search tables instead of silently falling back", async () => {
    const packDir = await writePack([civilArticle({ text: "Contrat depuis JSONL." })]);
    writeMalformedSqliteSearchIndex(packDir);

    await expect(searchLegalLibrary({ packDir, query: "contrat", limit: 3 })).rejects.toThrow(
      "legal search sqlite index invalid",
    );
  });

  it("rejects an external-content index whose legal_chunks table is missing", async () => {
    const packDir = await writePack([civilArticle({ text: "Contrat depuis JSONL." })]);
    writeMalformedExternalContentSqliteIndex(packDir);

    await expect(searchLegalLibrary({ packDir, query: "contrat", limit: 3 })).rejects.toThrow(
      "legal search sqlite index invalid",
    );
  });

  it("returns no fake data for an empty pack", async () => {
    const packDir = await writePack();
    const input = { packDir, query: "contrat", limit: 3 } satisfies LegalLibrarySearchInput;

    await expect(searchLegalLibrary(input)).resolves.toEqual([]);
  });
});

interface TestChunk {
  readonly id: string;
  readonly documentId: string;
  readonly title: string;
  readonly sourceId: string;
  readonly sourceKind: LegalSourceKind;
  readonly jurisdictionId: "FR";
  readonly citation: string;
  readonly url: string;
  readonly codeTitle: string | null;
  readonly effectiveDate: string | null;
  readonly articleNumber?: string | null;
  readonly decisionNumber?: string | null;
  readonly text: string;
}

async function writePack(chunks?: readonly TestChunk[]): Promise<string> {
  dir = await mkdtemp(join(tmpdir(), "praxia-legal-library-search-"));
  if (chunks !== undefined) await writeFile(join(dir, "chunks.jsonl"), jsonl(chunks));
  return dir;
}

function writeSqliteSearchIndex(packDir: string, chunks: readonly TestChunk[]): void {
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
    const insert = db.prepare(`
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
    `);
    for (const chunk of chunks) {
      insert.run(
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
        chunk.articleNumber ?? null,
        chunk.decisionNumber ?? null,
        chunk.text,
      );
    }
  } finally {
    db.close();
  }
  encryptLegalPackDbInPlace(join(packDir, "search.sqlite"), TEST_DB_KEY);
}

/**
 * Build a PRODUCTION-shaped external-content index via createLegalSearchSqlite:
 * the displayable columns live in a normal `legal_chunks` table and the FTS5
 * vtable only holds postings (read by the runtime through a JOIN on rowid).
 */
function writeExternalContentSqliteIndex(packDir: string, chunks: readonly TestChunk[]): void {
  const writer = createLegalSearchSqlite(join(packDir, "search.sqlite"));
  try {
    for (const chunk of chunks) {
      writer.insert({
        id: chunk.id,
        documentId: chunk.documentId,
        title: chunk.title,
        sourceId: chunk.sourceId,
        sourceKind: chunk.sourceKind,
        jurisdictionId: chunk.jurisdictionId,
        citation: chunk.citation,
        url: chunk.url,
        language: "fr",
        effectiveDate: chunk.effectiveDate,
        updatedAt: "2026-01-01T00:00:00.000Z",
        codeTitle: chunk.codeTitle,
        articleNumber: chunk.articleNumber ?? null,
        decisionNumber: chunk.decisionNumber ?? null,
        text: chunk.text,
      });
    }
    writer.finish();
  } catch (error) {
    writer.abort();
    throw error;
  }
  encryptLegalPackDbInPlace(join(packDir, "search.sqlite"), TEST_DB_KEY);
}

/**
 * External-content index whose `legal_chunks_fts` vtable is content-backed
 * (content='legal_chunks') but whose `legal_chunks` content table is missing.
 * The reader detects all-in-fts (no content table) and then fails querying the
 * absent displayable columns — must surface "legal search sqlite index invalid".
 */
function writeMalformedExternalContentSqliteIndex(packDir: string): void {
  const db = new Database(join(packDir, "search.sqlite"));
  try {
    db.exec(`
      CREATE VIRTUAL TABLE legal_chunks_fts USING fts5(
        title, citation, text,
        content = 'legal_chunks', content_rowid = 'rowid',
        prefix = '2 3 4',
        tokenize = 'unicode61 remove_diacritics 2'
      )
    `);
  } finally {
    db.close();
  }
  encryptLegalPackDbInPlace(join(packDir, "search.sqlite"), TEST_DB_KEY);
}

function writeSqliteWithoutSearchTable(packDir: string): void {
  const db = new Database(join(packDir, "search.sqlite"));
  try {
    db.exec("CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT)");
  } finally {
    db.close();
  }
  encryptLegalPackDbInPlace(join(packDir, "search.sqlite"), TEST_DB_KEY);
}

function writeMalformedSqliteSearchIndex(packDir: string): void {
  const db = new Database(join(packDir, "search.sqlite"));
  try {
    db.exec("CREATE VIRTUAL TABLE legal_chunks_fts USING fts5(id, title, text)");
  } finally {
    db.close();
  }
  encryptLegalPackDbInPlace(join(packDir, "search.sqlite"), TEST_DB_KEY);
}

function civilArticle(overrides: Partial<TestChunk> = {}): TestChunk {
  return {
    id: "fr-code-civil-1103-0001",
    documentId: "fr-code-civil-1103",
    title: "Code civil - Article 1103",
    sourceId: "legifrance",
    sourceKind: "statute",
    jurisdictionId: "FR",
    citation: "Code civil, art. 1103",
    url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
    codeTitle: "Code civil",
    effectiveDate: "2016-10-01",
    articleNumber: "1103",
    decisionNumber: null,
    text: "Les contrats legalement formes tiennent lieu de loi a ceux qui les ont faits.",
    ...overrides,
  };
}

function commerceArticle(overrides: Partial<TestChunk> = {}): TestChunk {
  return {
    id: "fr-code-commerce-l123-0001",
    documentId: "fr-code-commerce-l123",
    title: "Code de commerce - Article L123-1",
    sourceId: "legifrance",
    sourceKind: "statute",
    jurisdictionId: "FR",
    citation: "Code de commerce, art. L123-1",
    url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000000000123",
    codeTitle: "Code de commerce",
    effectiveDate: "2020-01-01",
    articleNumber: "L123-1",
    decisionNumber: null,
    text: "Societes commerciales et immatriculation au registre du commerce.",
    ...overrides,
  };
}

function caseLawDecision(overrides: Partial<TestChunk> = {}): TestChunk {
  return {
    id: "fr-cass-civ-2026-0001",
    documentId: "judilibre-6031f6d68f815e2f5c8d6f3a",
    title: "Cour de cassation - civile - 2026-05-21",
    sourceId: "judilibre",
    sourceKind: "case_law",
    jurisdictionId: "FR",
    citation: "Cour de cassation, civile, 2026-05-21, 22-12.345",
    url: "https://www.courdecassation.fr/decision/6031f6d68f815e2f5c8d6f3a",
    codeTitle: null,
    effectiveDate: "2026-05-21",
    articleNumber: null,
    decisionNumber: "22-12.345",
    text: "Decision de test de la Cour de cassation.",
    ...overrides,
  };
}

function packWriterChunk(overrides: Partial<TestChunk> = {}): TestChunk {
  return {
    id: "dila-legi-LEGIARTI000032040777-0001",
    documentId: "dila-legi-LEGIARTI000032040777",
    title: "Code civil - Article 1103",
    sourceId: "dila-legifrance-open-data",
    sourceKind: "statute",
    jurisdictionId: "FR",
    citation: "Code civil, art. 1103",
    url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040777",
    codeTitle: "Code civil",
    effectiveDate: "2016-10-01",
    articleNumber: "1103",
    decisionNumber: null,
    text: "Les contrats legalement formes tiennent lieu de loi a ceux qui les ont faits.",
    ...overrides,
  };
}

function numberedCivilArticles(count: number): TestChunk[] {
  return Array.from({ length: count }, (_, index) =>
    civilArticle({
      id: `fr-code-civil-${index + 1}-0001`,
      documentId: `fr-code-civil-${index + 1}`,
      citation: `Code civil, art. ${index + 1}`,
      text: `Contrat numero ${index + 1}.`,
    }),
  );
}

function jsonl(values: readonly unknown[]): string {
  return values.map((value) => JSON.stringify(value)).join("\n") + "\n";
}

interface PrepareProbe {
  readonly calls: { sql: string; rowCount: number }[];
  restore(): void;
}

type AllFn = (this: { source: string }, ...params: unknown[]) => unknown[];
interface StatementProto {
  all: AllFn;
  source: string;
}

/**
 * Spy on Statement.prototype.all to observe each executed SQL (via the
 * statement's own `source`) and how many rows it returned — proving the
 * two-step ranking/hydration split through the real public API, without
 * exposing internal functions. Spying on `all` (not `prepare`) leaves the
 * reader's own prepare/JOIN logic untouched.
 */
function instrumentPrepare(): PrepareProbe {
  const calls: { sql: string; rowCount: number }[] = [];
  const probeDb = new Database(":memory:");
  const statementProto = Object.getPrototypeOf(probeDb.prepare("SELECT 1")) as StatementProto;
  probeDb.close();

  const originalAll: AllFn = statementProto.all;
  statementProto.all = function patchedAll(this: { source: string }, ...params: unknown[]) {
    const rows = Reflect.apply(originalAll, this, params);
    calls.push({ sql: this.source, rowCount: rows.length });
    return rows;
  };

  return {
    calls,
    restore: () => {
      statementProto.all = originalAll;
    },
  };
}

describe("tiering — recherche multi-paliers (Cœur + jurisprudence)", () => {
  // Construit un index external-content (format prod) à un chemin explicite.
  function writeIndexAt(sqlitePath: string, chunks: readonly TestChunk[]): void {
    const writer = createLegalSearchSqlite(sqlitePath);
    try {
      for (const chunk of chunks) {
        writer.insert({
          id: chunk.id,
          documentId: chunk.documentId,
          title: chunk.title,
          sourceId: chunk.sourceId,
          sourceKind: chunk.sourceKind,
          jurisdictionId: chunk.jurisdictionId,
          citation: chunk.citation,
          url: chunk.url,
          language: "fr",
          effectiveDate: chunk.effectiveDate,
          updatedAt: "2026-01-01T00:00:00.000Z",
          codeTitle: chunk.codeTitle,
          articleNumber: chunk.articleNumber ?? null,
          decisionNumber: chunk.decisionNumber ?? null,
          text: chunk.text,
        });
      }
      writer.finish();
    } catch (error) {
      writer.abort();
      throw error;
    }
    encryptLegalPackDbInPlace(sqlitePath, TEST_DB_KEY);
  }

  // Pack à paliers : index Cœur à `<dir>/search.sqlite`, jurisprudence à
  // `<dir>/jurisprudence/search.sqlite` (optionnel = pas encore installée), et un
  // manifest.json portant additionalTiers→jurisprudence.
  async function writeTieredPack(
    coreChunks: readonly TestChunk[],
    caseLawChunks: readonly TestChunk[],
    options: { installJurisprudence: boolean },
  ): Promise<string> {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-tiered-"));
    writeIndexAt(join(dir, "search.sqlite"), coreChunks);
    if (options.installJurisprudence) {
      const jpPath = join(dir, "jurisprudence", "search.sqlite");
      await mkdir(dirname(jpPath), { recursive: true });
      writeIndexAt(jpPath, caseLawChunks);
    }
    await writeFile(
      join(dir, "manifest.json"),
      JSON.stringify({ additionalTiers: [{ tier: "case_law", path: "jurisprudence" }] }),
    );
    return dir;
  }

  it("fusionne les hits Cœur + jurisprudence quand les deux paliers sont installés", async () => {
    const packDir = await writeTieredPack(
      [civilArticle({ id: "core-1", documentId: "core-1", text: "Le contrat de vente entre les parties." })],
      [
        caseLawDecision({
          id: "jp-1",
          documentId: "jp-1",
          text: "Arret relatif au contrat litigieux porte en cassation.",
        }),
      ],
      { installJurisprudence: true },
    );
    const hits = await searchLegalLibrary({ packDir, query: "contrat", limit: 10 });
    const ids = hits.map((hit) => hit.id);
    expect(ids).toContain("core-1"); // Cœur
    expect(ids).toContain("jp-1"); // jurisprudence
  });

  it("recherche sur le Cœur seul quand la jurisprudence n'est pas encore installée (pas d'erreur)", async () => {
    const packDir = await writeTieredPack(
      [civilArticle({ id: "core-1", documentId: "core-1", text: "Le contrat de vente entre les parties." })],
      [caseLawDecision({ id: "jp-1", documentId: "jp-1", text: "Arret contrat cassation." })],
      { installJurisprudence: false },
    );
    const hits = await searchLegalLibrary({ packDir, query: "contrat", limit: 10 });
    expect(hits.map((hit) => hit.id)).toEqual(["core-1"]);
  });

  it("sans additionalTiers (pack mono), n'interroge que l'index principal", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-mono-"));
    writeIndexAt(join(dir, "search.sqlite"), [
      civilArticle({ id: "core-1", documentId: "core-1", text: "Le contrat de vente." }),
    ]);
    // Un sous-dossier jurisprudence existe MAIS aucun manifest.additionalTiers →
    // il ne doit PAS être interrogé (découverte pilotée par le manifeste signé).
    const jpPath = join(dir, "jurisprudence", "search.sqlite");
    await mkdir(dirname(jpPath), { recursive: true });
    writeIndexAt(jpPath, [caseLawDecision({ id: "jp-1", documentId: "jp-1", text: "Arret contrat." })]);
    const hits = await searchLegalLibrary({ packDir: dir, query: "contrat", limit: 10 });
    expect(hits.map((hit) => hit.id)).toEqual(["core-1"]);
  });
});

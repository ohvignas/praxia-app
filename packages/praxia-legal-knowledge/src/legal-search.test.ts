import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { searchLegalLibrary, getLegalLibraryCoverage } from "./legal-search.js";
import type { LegalSearchHit } from "./search-index.js";
import { ensureLegalLibraryStatsSidecar, readLegalLibraryStats } from "./library-stats.js";
import { createLegalSearchSqlite, type SearchIndexChunkRow } from "./search-sqlite.js";
import { encryptLegalPackDbInPlace } from "./legal-pack-db.js";

const TEST_DB_KEY = "e".repeat(64);

// The runtime hydrates sourceKind from the chunk row, but LegalSearchHit's
// static type (LegalChunk + score) does not declare it. Read it through this
// helper in assertions that check the filter actually narrowed by sourceKind.
const sourceKindOf = (hit: LegalSearchHit): string | undefined =>
  (hit as { sourceKind?: string }).sourceKind;

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "legal-search-"));
  process.env.PRAXIA_DB_KEY = TEST_DB_KEY;
});
afterEach(async () => {
  delete process.env.PRAXIA_DB_KEY;
  await rm(dir, { recursive: true, force: true });
});

function chunk(overrides: Partial<SearchIndexChunkRow> & { id: string }): SearchIndexChunkRow {
  return {
    documentId: `doc-${overrides.id}`,
    title: `Titre ${overrides.id}`,
    sourceId: "fr-legifrance",
    sourceKind: "statute",
    jurisdictionId: "FR",
    citation: `cit-${overrides.id}`,
    url: `https://example.test/${overrides.id}`,
    language: "fr",
    effectiveDate: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    codeTitle: null,
    articleNumber: null,
    decisionNumber: null,
    text: "texte",
    ...overrides,
  };
}

/** Build a real external-content index (legal_chunks + content-backed FTS). */
function buildExternalContent(rows: SearchIndexChunkRow[]): string {
  const path = join(dir, "search.sqlite");
  const writer = createLegalSearchSqlite(path);
  for (const row of rows) writer.insert(row);
  writer.finish();
  encryptLegalPackDbInPlace(path, TEST_DB_KEY);
  return path;
}

/**
 * Build the OLD all-in-fts format: every column lives inside the FTS5 vtable
 * (the displayable columns UNINDEXED), with NO `legal_chunks` content table.
 * This is what the runtime reader queried directly before external-content.
 */
function buildLegacyAllInFts(rows: SearchIndexChunkRow[]): string {
  const path = join(dir, "search.sqlite");
  const db = new Database(path);
  db.exec(`
    CREATE VIRTUAL TABLE legal_chunks_fts USING fts5(
      id UNINDEXED, documentId UNINDEXED, title, sourceId UNINDEXED, sourceKind UNINDEXED,
      jurisdictionId UNINDEXED, citation, url UNINDEXED, codeTitle UNINDEXED, effectiveDate UNINDEXED,
      articleNumber UNINDEXED, decisionNumber UNINDEXED, text,
      prefix = '2 3 4', tokenize = 'unicode61 remove_diacritics 2'
    );
  `);
  const insert = db.prepare(
    `INSERT INTO legal_chunks_fts
       (id, documentId, title, sourceId, sourceKind, jurisdictionId, citation, url, codeTitle, effectiveDate, articleNumber, decisionNumber, text)
     VALUES (@id, @documentId, @title, @sourceId, @sourceKind, @jurisdictionId, @citation, @url, @codeTitle, @effectiveDate, @articleNumber, @decisionNumber, @text)`,
  );
  for (const row of rows) {
    insert.run({
      id: row.id,
      documentId: row.documentId,
      title: row.title,
      sourceId: row.sourceId,
      sourceKind: row.sourceKind,
      jurisdictionId: row.jurisdictionId,
      citation: row.citation,
      url: row.url,
      codeTitle: row.codeTitle,
      effectiveDate: row.effectiveDate,
      articleNumber: row.articleNumber,
      decisionNumber: row.decisionNumber,
      text: row.text,
    });
  }
  db.close();
  encryptLegalPackDbInPlace(path, TEST_DB_KEY);
  return path;
}

const SAMPLE: SearchIndexChunkRow[] = [
  chunk({
    id: "a",
    title: "Obligation de moyens",
    sourceKind: "statute",
    citation: "Article 1217 du Code civil",
    codeTitle: "Code civil",
    articleNumber: "1217",
    effectiveDate: "2016-10-01",
    text: "Le debiteur d'une obligation contractuelle inexecutee engage sa responsabilite.",
  }),
  chunk({
    id: "b",
    title: "Cour de cassation chambre civile",
    sourceKind: "case_law",
    citation: "Cass. civ. 1re, 2020",
    codeTitle: null,
    decisionNumber: "19-12345",
    effectiveDate: "2020-03-12",
    text: "La responsabilite contractuelle suppose un manquement a une obligation.",
  }),
  chunk({
    id: "c",
    title: "Code penal sanction",
    sourceKind: "statute",
    citation: "Article 222 du Code penal",
    codeTitle: "Code penal",
    articleNumber: "222",
    effectiveDate: "2010-01-01",
    text: "Une obligation penale distincte sans rapport avec la responsabilite civile.",
  }),
];

describe("searchLegalLibrary on external-content index", () => {
  it("returns hydrated hits read via JOIN rowid", async () => {
    buildExternalContent(SAMPLE);

    const hits = await searchLegalLibrary({ packDir: dir, query: "obligation", limit: 10 });

    expect(hits.length).toBeGreaterThan(0);
    const a = hits.find((hit) => hit.id === "a");
    expect(a).toBeDefined();
    // Columns hydrated from legal_chunks, not NULL from the vtable.
    expect(a?.title).toBe("Obligation de moyens");
    expect(a?.citation).toBe("Article 1217 du Code civil");
    expect(a?.sourceId).toBe("fr-legifrance");
    expect(a?.text.length).toBeGreaterThan(0);
    // The snippet (hit.text) contains the matched term.
    expect(a?.text.toLowerCase()).toContain("obligation");
  });

  it("applies the sourceKinds filter", async () => {
    buildExternalContent(SAMPLE);

    const hits = await searchLegalLibrary({
      packDir: dir,
      query: "responsabilite",
      limit: 10,
      filters: { sourceKinds: ["case_law"] },
    });

    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => sourceKindOf(hit) === "case_law")).toBe(true);
    expect(hits.map((hit) => hit.id)).toContain("b");
  });

  it("applies the codeTitle filter", async () => {
    buildExternalContent(SAMPLE);

    const hits = await searchLegalLibrary({
      packDir: dir,
      query: "obligation",
      limit: 10,
      filters: { codeTitle: "Code civil" },
    });

    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => hit.id === "a")).toBe(true);
  });

  it("applies the fromDate/toDate filters", async () => {
    buildExternalContent(SAMPLE);

    const hits = await searchLegalLibrary({
      packDir: dir,
      query: "obligation responsabilite",
      limit: 10,
      filters: { fromDate: "2015-01-01", toDate: "2018-01-01" },
    });

    expect(hits.length).toBeGreaterThan(0);
    // Only chunk "a" (2016-10-01) falls in range; b (2020) and c (2010) excluded.
    expect(hits.map((hit) => hit.id)).toEqual(["a"]);
  });
});

describe("searchLegalLibrary compatibility with the legacy all-in-fts index", () => {
  it("still reads an index that stores every column inside the FTS vtable", async () => {
    buildLegacyAllInFts(SAMPLE);

    const hits = await searchLegalLibrary({ packDir: dir, query: "obligation", limit: 10 });

    expect(hits.length).toBeGreaterThan(0);
    const a = hits.find((hit) => hit.id === "a");
    expect(a).toBeDefined();
    expect(a?.title).toBe("Obligation de moyens");
    expect(a?.citation).toBe("Article 1217 du Code civil");
    expect(a?.text.toLowerCase()).toContain("obligation");
  });

  it("applies filters on the legacy format too", async () => {
    buildLegacyAllInFts(SAMPLE);

    const hits = await searchLegalLibrary({
      packDir: dir,
      query: "responsabilite",
      limit: 10,
      filters: { sourceKinds: ["case_law"] },
    });

    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => sourceKindOf(hit) === "case_law")).toBe(true);
  });
});

describe("library-stats on external-content index", () => {
  it("groups documents by sourceKind from the content table", async () => {
    buildExternalContent(SAMPLE);
    // ensureLegalLibraryStatsSidecar reads manifest.json for the pack version.
    await rm(join(dir, "manifest.json"), { force: true });
    await writeFile(join(dir, "manifest.json"), JSON.stringify({ version: "test-1" }), "utf8");

    await ensureLegalLibraryStatsSidecar(dir);
    const stats = await readLegalLibraryStats(dir);

    expect(stats).not.toBeNull();
    expect(stats?.packVersion).toBe("test-1");
    // 2 distinct statute docs (a, c) + 1 case_law doc (b).
    expect(stats?.documentsBySourceKind).toEqual({ statute: 2, case_law: 1 });
    expect(stats?.totalDocuments).toBe(3);
  });
});

/** Builds a Core manifest with sourceKinds and an additionalTiers entry for case_law. */
async function writeCoreManifest(packDir: string): Promise<void> {
  const manifest = {
    packId: "fr-test",
    jurisdictionId: "FR",
    version: "2026.01.01",
    generatedAt: "2026-01-01T00:00:00.000Z",
    minAppVersion: "0.1.0",
    coverage: {
      label: "France (Cœur)",
      canonicalNotice: "Pack juridique France — codes, lois, règlements, conventions, constit.",
      jurisdictions: ["FR"],
      sourceKinds: ["statute", "regulation", "convention", "constit"],
    },
    tier: "core",
    additionalTiers: [{ tier: "case_law", path: "jurisprudence" }],
    sourceSnapshot: [{ sourceId: "fr-legifrance", checkedAt: "2026-01-01T00:00:00.000Z", upstreamVersion: "1.0" }],
    artifacts: [{ path: "search.sqlite", sha256: "a".repeat(64), bytes: 1, role: "search_index" }],
  };
  await writeFile(join(packDir, "manifest.json"), JSON.stringify(manifest), "utf8");
}

describe("getLegalLibraryCoverage", () => {
  it("returns core sourceKinds as ready, case_law as pending when jurisprudence/search.sqlite absent", async () => {
    await writeCoreManifest(dir);
    // No jurisprudence/search.sqlite — tier is still downloading.

    const cov = await getLegalLibraryCoverage(dir);

    expect(cov.ready).toEqual(expect.arrayContaining(["statute", "regulation", "convention", "constit"]));
    expect(cov.ready).toHaveLength(4);
    expect(cov.pending).toEqual(["case_law"]);
  });

  it("returns case_law as ready when jurisprudence/search.sqlite exists", async () => {
    await writeCoreManifest(dir);
    // Create the jurisprudence index file (content irrelevant for the existence check).
    await mkdir(join(dir, "jurisprudence"), { recursive: true });
    await writeFile(join(dir, "jurisprudence", "search.sqlite"), "dummy", "utf8");

    const cov = await getLegalLibraryCoverage(dir);

    expect(cov.ready).toEqual(expect.arrayContaining(["statute", "regulation", "convention", "constit", "case_law"]));
    expect(cov.ready).toHaveLength(5);
    expect(cov.pending).toHaveLength(0);
  });

  it("returns empty ready/pending when manifest is absent (no pack installed)", async () => {
    // No manifest.json in dir.
    const cov = await getLegalLibraryCoverage(dir);

    expect(cov.ready).toHaveLength(0);
    expect(cov.pending).toHaveLength(0);
  });
});

import { existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { cp, constants } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import Database from "better-sqlite3-multiple-ciphers";

import { applyDelta } from "../electron/legal-pack-delta";
import { createLegalSearchSqlite, encryptLegalPackDbInPlace } from "../../praxia-legal-knowledge/src/index.js";

const JID = "FR";
const FROM_VERSION = "2026.06.01";
const TO_VERSION = "2026.06.02";
// Le pack est chiffré au repos : les fixtures `search.sqlite` doivent être chiffrées
// (clé du coffre) pour rester lisibles par `applyDeltaToSqlite` (qui ouvre avec la clé).
const TEST_DB_KEY = "a".repeat(64);

beforeEach(() => {
  process.env.PRAXIA_DB_KEY = TEST_DB_KEY;
});
afterEach(() => {
  delete process.env.PRAXIA_DB_KEY;
});

/** Ouvre un `search.sqlite` chiffré avec la clé de test (séquence PRAGMA cap). */
function openEncrypted(path: string, readonly: boolean): Database.Database {
  const db = new Database(path, readonly ? { readonly: true, fileMustExist: true } : {});
  db.pragma("cipher='sqlcipher'");
  db.pragma(`hexkey='${TEST_DB_KEY}'`);
  db.pragma("user_version");
  return db;
}

interface FullChunkRow {
  id: string;
  documentId: string;
  title: string;
  sourceId: string;
  sourceKind: string;
  jurisdictionId: string;
  citation: string;
  url: string;
  language: string;
  effectiveDate: string;
  updatedAt: string;
  codeTitle: string | null;
  articleNumber: string | null;
  decisionNumber: string | null;
  text: string;
}

function docRow(id: string, text: string) {
  return {
    id,
    jurisdictionId: JID,
    sourceId: "dila-legifrance-open-data",
    sourceKind: "regulation",
    title: `Titre ${id}`,
    citation: `Citation ${id}`,
    url: `https://example.test/${id}`,
    language: "fr",
    effectiveDate: "2026-01-01",
    updatedAt: "2026-01-01T00:00:00.000Z",
    codeTitle: `Code ${id}`,
    articleNumber: "1",
    decisionNumber: null,
    parentPath: [`Code ${id}`],
    contentHash: `hash-${id}-${text}`,
    metadata: {},
    text,
  };
}

function chunkRow(documentId: string, chunkText: string, index = 1): FullChunkRow {
  const padded = String(index).padStart(4, "0");
  const d = docRow(documentId, chunkText);
  return {
    id: `${documentId}-${padded}`,
    documentId,
    title: d.title,
    sourceId: d.sourceId,
    sourceKind: d.sourceKind,
    jurisdictionId: d.jurisdictionId,
    citation: d.citation,
    url: d.url,
    language: d.language,
    effectiveDate: d.effectiveDate,
    updatedAt: d.updatedAt,
    codeTitle: d.codeTitle,
    articleNumber: d.articleNumber,
    decisionNumber: d.decisionNumber,
    text: chunkText,
  };
}

function citationRow(documentId: string) {
  const d = docRow(documentId, "");
  return {
    id: documentId,
    documentId,
    jurisdictionId: JID,
    sourceId: d.sourceId,
    sourceKind: d.sourceKind,
    label: d.citation,
    title: d.title,
    url: d.url,
  };
}

function jsonl(rows: unknown[]): string {
  return rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
}

function buildFtsIndex(path: string, chunks: FullChunkRow[]): void {
  const db = new Database(path);
  db.exec(`
    CREATE VIRTUAL TABLE legal_chunks_fts USING fts5(
      id UNINDEXED,
      documentId UNINDEXED,
      title,
      sourceId UNINDEXED,
      sourceKind UNINDEXED,
      jurisdictionId UNINDEXED,
      citation,
      url UNINDEXED,
      codeTitle UNINDEXED,
      effectiveDate UNINDEXED,
      articleNumber UNINDEXED,
      decisionNumber UNINDEXED,
      text,
      tokenize = 'unicode61 remove_diacritics 2'
    );
  `);
  const insert = db.prepare(
    `INSERT INTO legal_chunks_fts
      (id, documentId, title, sourceId, sourceKind, jurisdictionId, citation, url, codeTitle, effectiveDate, articleNumber, decisionNumber, text)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const tx = db.transaction((rows: FullChunkRow[]) => {
    for (const c of rows) {
      insert.run(
        c.id,
        c.documentId,
        c.title,
        c.sourceId,
        c.sourceKind,
        c.jurisdictionId,
        c.citation,
        c.url,
        c.codeTitle,
        c.effectiveDate,
        c.articleNumber,
        c.decisionNumber,
        c.text,
      );
    }
  });
  tx(chunks);
  db.close();
  encryptLegalPackDbInPlace(path, TEST_DB_KEY);
}

/**
 * Builds the modern EXTERNAL-CONTENT index (a `legal_chunks` content table +
 * a `legal_chunks_fts` vtable holding only title/citation/text postings) using
 * the production writer `createLegalSearchSqlite`, so the test exercises the
 * exact schema the runtime ships.
 */
function buildExternalContentIndex(path: string, chunks: FullChunkRow[]): void {
  const writer = createLegalSearchSqlite(path);
  for (const c of chunks) {
    writer.insert({
      id: c.id,
      documentId: c.documentId,
      title: c.title,
      sourceId: c.sourceId,
      sourceKind: c.sourceKind as never,
      jurisdictionId: c.jurisdictionId as never,
      citation: c.citation,
      url: c.url,
      language: c.language,
      effectiveDate: c.effectiveDate,
      updatedAt: c.updatedAt,
      codeTitle: c.codeTitle,
      articleNumber: c.articleNumber,
      decisionNumber: c.decisionNumber,
      text: c.text,
    });
  }
  writer.finish();
  encryptLegalPackDbInPlace(path, TEST_DB_KEY);
}

interface QueriedChunk {
  id: string;
  documentId: string;
  text: string;
}

function queryFts(path: string, match: string): QueriedChunk[] {
  const db = openEncrypted(path, true);
  try {
    // Quote the term as an FTS5 phrase so hyphens are not parsed as operators.
    const rows = db
      .prepare(
        `SELECT id, documentId, text FROM legal_chunks_fts WHERE legal_chunks_fts MATCH ? ORDER BY rank`,
      )
      .all(`"${match}"`) as QueriedChunk[];
    return rows;
  } finally {
    db.close();
  }
}

function allDocIds(path: string): string[] {
  const db = openEncrypted(path, true);
  try {
    const rows = db.prepare(`SELECT DISTINCT documentId FROM legal_chunks_fts ORDER BY documentId`).all() as {
      documentId: string;
    }[];
    return rows.map((r) => r.documentId);
  } finally {
    db.close();
  }
}

/** External-content MATCH: join the vtable to the content table on rowid. */
function queryExternalContent(path: string, match: string): QueriedChunk[] {
  const db = openEncrypted(path, true);
  try {
    const rows = db
      .prepare(
        `SELECT lc.id AS id, lc.documentId AS documentId, lc.text AS text
           FROM legal_chunks_fts
           JOIN legal_chunks lc ON lc.rowid = legal_chunks_fts.rowid
          WHERE legal_chunks_fts MATCH ?
          ORDER BY rank`,
      )
      .all(`"${match}"`) as QueriedChunk[];
    return rows;
  } finally {
    db.close();
  }
}

function externalContentDocIds(path: string): string[] {
  const db = openEncrypted(path, true);
  try {
    const rows = db
      .prepare(`SELECT DISTINCT documentId FROM legal_chunks ORDER BY documentId`)
      .all() as { documentId: string }[];
    return rows.map((r) => r.documentId);
  } finally {
    db.close();
  }
}

/** Row counts of the content table and its FTS sidecar — must stay equal. */
function externalContentCounts(path: string): { content: number; fts: number } {
  const db = openEncrypted(path, true);
  try {
    const content = (db.prepare(`SELECT count(*) AS n FROM legal_chunks`).get() as { n: number }).n;
    const fts = (db.prepare(`SELECT count(*) AS n FROM legal_chunks_fts`).get() as { n: number }).n;
    return { content, fts };
  } finally {
    db.close();
  }
}

/**
 * Structural FTS5 integrity probe. A count(fts) == count(content) check is NOT
 * sufficient on external-content: a bad 'delete' still retires the %_docsize row
 * (count stays equal) yet leaves the postings desynced. The FTS5 'integrity-check'
 * special walks the shadow tables (postings/docsize b-trees) and THROWS if their
 * structure is inconsistent — a defense-in-depth assertion the count check cannot
 * make. (Note: a desynced delete in this engine usually surfaces even earlier, as
 * a "database disk image is malformed" from the very next index write inside
 * applyDelta; integrity-check is the belt to that suspenders.)
 */
function assertFtsIntegrity(sqlitePath: string): void {
  const db = openEncrypted(sqlitePath, false);
  try {
    db.prepare("INSERT INTO legal_chunks_fts(legal_chunks_fts) VALUES('integrity-check')").run();
  } finally {
    db.close();
  }
}

function readJsonlIds(path: string, field: string): string[] {
  const raw = readFileSync(path, "utf8");
  const ids: string[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const row = JSON.parse(trimmed) as Record<string, unknown>;
    const value = row[field];
    if (typeof value === "string") ids.push(value);
  }
  return ids;
}

function readInstalledVersion(activeDir: string): string {
  const record = JSON.parse(readFileSync(join(activeDir, "install-record.json"), "utf8")) as { version: string };
  return record.version;
}

/** Builds a complete active/FR pack: docs "a" and "b", each with one chunk. */
function buildActivePack(dataRoot: string): string {
  const activeDir = join(dataRoot, "legal-knowledge", "active", JID);
  mkdirSync(activeDir, { recursive: true });

  // Documents jsonl
  writeFileSync(join(activeDir, "documents.jsonl"), jsonl([docRow("a", "alpha-content"), docRow("b", "bravo-old-content")]));
  // Chunks jsonl (one chunk per doc)
  writeFileSync(
    join(activeDir, "chunks.jsonl"),
    jsonl([chunkRow("a", "alpha-content"), chunkRow("b", "bravo-old-content")]),
  );
  // Citations jsonl
  writeFileSync(join(activeDir, "citations.jsonl"), jsonl([citationRow("a"), citationRow("b")]));
  // toc jsonl (left untouched by delta; include leaf rows to assert it stays put)
  writeFileSync(
    join(activeDir, "toc.jsonl"),
    jsonl([
      { id: "a", jurisdictionId: JID, sourceId: "dila-legifrance-open-data", sourceKind: "regulation", title: "Titre a", path: ["x"], parentPath: [], depth: 0 },
      { id: "b", jurisdictionId: JID, sourceId: "dila-legifrance-open-data", sourceKind: "regulation", title: "Titre b", path: ["x"], parentPath: [], depth: 0 },
    ]),
  );
  // search.sqlite FTS index
  buildFtsIndex(join(activeDir, "search.sqlite"), [chunkRow("a", "alpha-content"), chunkRow("b", "bravo-old-content")]);

  // manifest.json (current)
  writeFileSync(
    join(activeDir, "manifest.json"),
    JSON.stringify({ packId: "fr-official", jurisdictionId: JID, version: FROM_VERSION, signature: "x" }, null, 2),
  );
  // install-record.json
  writeFileSync(
    join(activeDir, "install-record.json"),
    JSON.stringify(
      {
        packId: "fr-official",
        jurisdictionId: JID,
        version: FROM_VERSION,
        activeDir,
        installedAt: "2026-06-01T00:00:00.000Z",
        previousVersion: null,
      },
      null,
      2,
    ),
  );
  return activeDir;
}

/**
 * Same active/FR pack as `buildActivePack`, but the search.sqlite index uses the
 * modern EXTERNAL-CONTENT schema (`legal_chunks` content table + external-content
 * `legal_chunks_fts`). Everything else (jsonl, manifest, install-record) is identical.
 */
function buildExternalContentPack(dataRoot: string): string {
  const activeDir = buildActivePack(dataRoot);
  // Replace the all-in-fts index written by buildActivePack with the external-content
  // one. Remove the file first so createLegalSearchSqlite starts from a clean DB.
  rmSync(join(activeDir, "search.sqlite"), { force: true });
  buildExternalContentIndex(join(activeDir, "search.sqlite"), [
    chunkRow("a", "alpha-content"),
    chunkRow("b", "bravo-old-content"),
  ]);
  return activeDir;
}

/**
 * Builds a delta dir: updated "b" (new chunk text), added "c", tombstone for "a".
 * If `corruptChunks` is set, chunks.jsonl is malformed (to test rollback).
 */
function buildDeltaDir(dataRoot: string, opts: { corruptChunks?: boolean } = {}): string {
  const deltaDir = join(dataRoot, "incoming-delta");
  mkdirSync(deltaDir, { recursive: true });

  writeFileSync(join(deltaDir, "documents.jsonl"), jsonl([docRow("b", "bravo-new-content"), docRow("c", "charlie-content")]));

  if (opts.corruptChunks) {
    writeFileSync(join(deltaDir, "chunks.jsonl"), "{ this is not valid json\n");
  } else {
    writeFileSync(
      join(deltaDir, "chunks.jsonl"),
      jsonl([chunkRow("b", "bravo-new-content"), chunkRow("c", "charlie-content")]),
    );
  }

  writeFileSync(join(deltaDir, "citations.jsonl"), jsonl([citationRow("b"), citationRow("c")]));
  writeFileSync(
    join(deltaDir, "tombstones.jsonl"),
    jsonl([
      {
        id: "a",
        documentId: "a",
        jurisdictionId: JID,
        sourceId: "dila-legifrance-open-data",
        sourceKind: "regulation",
        upstreamId: "a",
        reason: "delta_removed",
        checkedAt: "2026-06-02T00:00:00.000Z",
      },
    ]),
  );
  writeFileSync(
    join(deltaDir, "manifest.signed.json"),
    JSON.stringify({ manifest: { fromVersion: FROM_VERSION, toVersion: TO_VERSION }, signature: "x" }, null, 2),
  );
  return deltaDir;
}

/** The full target manifest the client already fetched for `toVersion`. */
function targetManifest() {
  return {
    packId: "fr-official",
    jurisdictionId: JID,
    version: TO_VERSION,
    generatedAt: "2026-06-02T00:00:00.000Z",
    minAppVersion: "0.1.0",
    coverage: {
      label: "France",
      canonicalNotice: "Verifier la source.",
      jurisdictions: [JID],
      sourceKinds: ["regulation"],
    },
    sourceSnapshot: [
      { sourceId: "dila-legifrance-open-data", checkedAt: "2026-06-02T00:00:00.000Z", upstreamVersion: "2026-06-02" },
    ],
    artifacts: [],
    signature: "x",
  };
}

describe("applyDelta", () => {
  it("applies a delta atomically: updates, adds, tombstones, bumps version", async () => {
    const dataRoot = mkdtempSync(join(tmpdir(), "praxia-delta-apply-"));
    const activeDir = buildActivePack(dataRoot);
    const deltaDir = buildDeltaDir(dataRoot);

    await applyDelta({
      dataRoot,
      jurisdictionId: JID,
      deltaDir,
      toVersion: TO_VERSION,
      manifest: targetManifest(),
    });

    const sqlitePath = join(activeDir, "search.sqlite");

    // Added "c" is searchable.
    const cHits = queryFts(sqlitePath, "charlie-content");
    expect(cHits.map((h) => h.documentId)).toEqual(["c"]);

    // Updated "b": old text gone, new text present.
    expect(queryFts(sqlitePath, "bravo-old-content")).toHaveLength(0);
    const bHits = queryFts(sqlitePath, "bravo-new-content");
    expect(bHits.map((h) => h.documentId)).toEqual(["b"]);

    // Tombstoned "a": no rows remain.
    expect(allDocIds(sqlitePath)).toEqual(["b", "c"]);

    // documents.jsonl: no "a", contains updated "b" + "c".
    const docIds = readJsonlIds(join(activeDir, "documents.jsonl"), "id");
    expect(docIds).not.toContain("a");
    expect(new Set(docIds)).toEqual(new Set(["b", "c"]));

    // chunks.jsonl: no "a", "b" updated text present, "c" present.
    const chunkDocIds = readJsonlIds(join(activeDir, "chunks.jsonl"), "documentId");
    expect(chunkDocIds).not.toContain("a");
    expect(new Set(chunkDocIds)).toEqual(new Set(["b", "c"]));
    const chunksRaw = readFileSync(join(activeDir, "chunks.jsonl"), "utf8");
    expect(chunksRaw).toContain("bravo-new-content");
    expect(chunksRaw).not.toContain("bravo-old-content");

    // citations.jsonl: no "a".
    const citationDocIds = readJsonlIds(join(activeDir, "citations.jsonl"), "documentId");
    expect(citationDocIds).not.toContain("a");
    expect(new Set(citationDocIds)).toEqual(new Set(["b", "c"]));

    // toc.jsonl untouched.
    expect(readJsonlIds(join(activeDir, "toc.jsonl"), "id").sort()).toEqual(["a", "b"]);

    // install-record.json version bumped, previousVersion recorded.
    const record = JSON.parse(readFileSync(join(activeDir, "install-record.json"), "utf8")) as {
      version: string;
      previousVersion: string | null;
    };
    expect(record.version).toBe(TO_VERSION);
    expect(record.previousVersion).toBe(FROM_VERSION);

    // manifest.json refreshed to the target manifest.
    const manifest = JSON.parse(readFileSync(join(activeDir, "manifest.json"), "utf8")) as { version: string };
    expect(manifest.version).toBe(TO_VERSION);
  });

  it("leaves the active pack byte-identical when the delta is malformed", async () => {
    const dataRoot = mkdtempSync(join(tmpdir(), "praxia-delta-apply-fail-"));
    const activeDir = buildActivePack(dataRoot);
    const deltaDir = buildDeltaDir(dataRoot, { corruptChunks: true });

    const sqlitePath = join(activeDir, "search.sqlite");
    const beforeSqlite = readFileSync(sqlitePath);
    const beforeDocs = readFileSync(join(activeDir, "documents.jsonl"), "utf8");
    const beforeChunks = readFileSync(join(activeDir, "chunks.jsonl"), "utf8");
    const beforeCitations = readFileSync(join(activeDir, "citations.jsonl"), "utf8");
    const beforeManifest = readFileSync(join(activeDir, "manifest.json"), "utf8");

    await expect(
      applyDelta({
        dataRoot,
        jurisdictionId: JID,
        deltaDir,
        toVersion: TO_VERSION,
        manifest: targetManifest(),
      }),
    ).rejects.toThrow();

    // Version unchanged.
    expect(readInstalledVersion(activeDir)).toBe(FROM_VERSION);

    // "a" still present in the FTS index.
    expect(allDocIds(sqlitePath)).toEqual(["a", "b"]);
    expect(queryFts(sqlitePath, "alpha-content").map((h) => h.documentId)).toEqual(["a"]);
    expect(queryFts(sqlitePath, "bravo-old-content").map((h) => h.documentId)).toEqual(["b"]);

    // All files byte-identical to before.
    expect(readFileSync(sqlitePath).equals(beforeSqlite)).toBe(true);
    expect(readFileSync(join(activeDir, "documents.jsonl"), "utf8")).toBe(beforeDocs);
    expect(readFileSync(join(activeDir, "chunks.jsonl"), "utf8")).toBe(beforeChunks);
    expect(readFileSync(join(activeDir, "citations.jsonl"), "utf8")).toBe(beforeCitations);
    expect(readFileSync(join(activeDir, "manifest.json"), "utf8")).toBe(beforeManifest);

    // No staging dir leaks on failure.
    expect(existsSync(join(dataRoot, "legal-knowledge", "staging"))).toBe(false);
  });

  it("leaves the active pack untouched when a delta chunk row is structurally invalid", async () => {
    const dataRoot = mkdtempSync(join(tmpdir(), "praxia-delta-apply-badrow-"));
    const activeDir = buildActivePack(dataRoot);
    const deltaDir = buildDeltaDir(dataRoot);
    // Parseable JSON, but missing the required `text` column → fails after copy.
    writeFileSync(
      join(deltaDir, "chunks.jsonl"),
      JSON.stringify({ id: "c-0001", documentId: "c", title: "t", sourceId: "s", sourceKind: "regulation", jurisdictionId: JID, citation: "c", url: "https://x.test/c" }) + "\n",
    );

    const sqlitePath = join(activeDir, "search.sqlite");
    const beforeSqlite = readFileSync(sqlitePath);

    await expect(
      applyDelta({ dataRoot, jurisdictionId: JID, deltaDir, toVersion: TO_VERSION, manifest: targetManifest() }),
    ).rejects.toThrow();

    expect(readInstalledVersion(activeDir)).toBe(FROM_VERSION);
    expect(allDocIds(sqlitePath)).toEqual(["a", "b"]);
    expect(readFileSync(sqlitePath).equals(beforeSqlite)).toBe(true);
    expect(existsSync(join(dataRoot, "legal-knowledge", "staging"))).toBe(false);
  });

  it("applies a delta to an EXTERNAL-CONTENT index without desyncing the rowid sidecar", async () => {
    const dataRoot = mkdtempSync(join(tmpdir(), "praxia-delta-extcontent-"));
    const activeDir = buildExternalContentPack(dataRoot);
    const deltaDir = buildDeltaDir(dataRoot); // tombstone "a", update "b", add "c"

    await applyDelta({
      dataRoot,
      jurisdictionId: JID,
      deltaDir,
      toVersion: TO_VERSION,
      manifest: targetManifest(),
    });

    const sqlitePath = join(activeDir, "search.sqlite");

    // STRUCTURAL: walk the FTS5 shadow tables; throws on posting/docsize drift that
    // count(fts)==count(content) cannot see. Belt to the count check below.
    assertFtsIntegrity(sqlitePath);

    // Content table: "a" gone, "b" + "c" present.
    expect(externalContentDocIds(sqlitePath)).toEqual(["b", "c"]);

    // INTEGRITY: the external-content vtable must hold exactly one posting set per
    // content row. A drifted rowid would leave count(fts) != count(content) and
    // silently corrupt MATCH for the whole fleet on the next nightly delta.
    const counts = externalContentCounts(sqlitePath);
    expect(counts.fts).toBe(counts.content);
    expect(counts.content).toBe(2);

    // Added "c" is searchable via MATCH joined back to the content table.
    expect(queryExternalContent(sqlitePath, "charlie-content").map((h) => h.documentId)).toEqual(["c"]);

    // Updated "b": new text present, the document "a" is gone from results.
    const bHits = queryExternalContent(sqlitePath, "bravo-new-content");
    expect(bHits.map((h) => h.documentId)).toEqual(["b"]);

    // PURGE: this test must be self-sufficient — the old postings of the tombstoned
    // doc ("a") and the replaced doc's previous text ("b") must yield 0 hits.
    expect(queryExternalContent(sqlitePath, "alpha-content")).toHaveLength(0);
    expect(queryExternalContent(sqlitePath, "bravo-old-content")).toHaveLength(0);

    // jsonl side mutated identically to the all-in-fts path.
    expect(new Set(readJsonlIds(join(activeDir, "documents.jsonl"), "id"))).toEqual(new Set(["b", "c"]));

    // Version bumped.
    expect(readInstalledVersion(activeDir)).toBe(TO_VERSION);
  });

  it("removes the old postings of a deleted document from an EXTERNAL-CONTENT index", async () => {
    const dataRoot = mkdtempSync(join(tmpdir(), "praxia-delta-extcontent-del-"));
    const activeDir = buildExternalContentPack(dataRoot);
    const deltaDir = buildDeltaDir(dataRoot);

    const sqlitePath = join(activeDir, "search.sqlite");

    // Before: a term unique to "a" is searchable.
    expect(queryExternalContent(sqlitePath, "alpha-content").map((h) => h.documentId)).toEqual(["a"]);
    // And "b" still carries its OLD text.
    expect(queryExternalContent(sqlitePath, "bravo-old-content").map((h) => h.documentId)).toEqual(["b"]);

    await applyDelta({
      dataRoot,
      jurisdictionId: JID,
      deltaDir,
      toVersion: TO_VERSION,
      manifest: targetManifest(),
    });

    // STRUCTURAL: walk the FTS5 shadow tables after the delete+insert cycle; throws
    // on posting/docsize drift the count check (below) cannot see.
    assertFtsIntegrity(sqlitePath);

    // The FTS 'delete' special must have retired the old postings: both the
    // tombstoned doc's unique term AND the replaced doc's old term yield 0 hits.
    expect(queryExternalContent(sqlitePath, "alpha-content")).toHaveLength(0);
    expect(queryExternalContent(sqlitePath, "bravo-old-content")).toHaveLength(0);

    // Integrity holds after the delete+insert cycle too.
    const counts = externalContentCounts(sqlitePath);
    expect(counts.fts).toBe(counts.content);
  });

  it("cp avec mode COPYFILE_FICLONE copie correctement le contenu (reflink ou fallback normal)", async () => {
    // Vérifie que la constante COPYFILE_FICLONE est bien définie et que cp({mode}) produit
    // des fichiers identiques — que le FS supporte le reflink (APFS) ou non (fallback).
    const dir = mkdtempSync(join(tmpdir(), "praxia-ficlone-"));
    try {
      const src = join(dir, "src");
      const dst = join(dir, "dst");
      mkdirSync(join(src, "sub"), { recursive: true });
      writeFileSync(join(src, "a.txt"), "hello-reflink");
      writeFileSync(join(src, "sub", "b.txt"), "sub-content");

      await cp(src, dst, { recursive: true, mode: constants.COPYFILE_FICLONE });

      expect(readFileSync(join(dst, "a.txt"), "utf8")).toBe("hello-reflink");
      expect(readFileSync(join(dst, "sub", "b.txt"), "utf8")).toBe("sub-content");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("purge les postings d'un chunk a title/citation NULL via le 'delete' special", () => {
    // Resout la contradiction de revue : la suppression external-content passe le
    // rowid + les valeurs indexees (lues dans legal_chunks, NULL comprises) au
    // 'delete' special. Une colonne NULL n'avait indexe AUCUN token ; le rowid +
    // le `text` non-null suffisent a retirer les postings, sans orphelin.
    const dir = mkdtempSync(join(tmpdir(), "praxia-delta-null-"));
    const dbPath = join(dir, "search.sqlite");
    const db = new Database(dbPath);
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
      .prepare("INSERT INTO legal_chunks (id, documentId, title, citation, text) VALUES (?, ?, NULL, NULL, ?)")
      .run("n-0001", "n", "zorglubcontent unique");
    db.prepare("INSERT INTO legal_chunks_fts(rowid, title, citation, text) VALUES(?, NULL, NULL, ?)").run(
      Number(info.lastInsertRowid),
      "zorglubcontent unique",
    );
    db.close();
    // Le pack est chiffré au repos : chiffrer la fixture comme à l'écriture client.
    encryptLegalPackDbInPlace(dbPath, TEST_DB_KEY);

    // Avant : le terme du text est trouvable malgre title/citation NULL.
    expect(queryExternalContent(dbPath, "zorglubcontent").map((h) => h.documentId)).toEqual(["n"]);

    // Suppression EXACTE comme applyDeltaExternalContent : lecture des valeurs (NULL incluses) puis 'delete'.
    const mut = openEncrypted(dbPath, false);
    const stored = mut
      .prepare("SELECT rowid AS rowid, title, citation, text FROM legal_chunks WHERE documentId = ?")
      .get("n") as { rowid: number; title: string | null; citation: string | null; text: string | null };
    mut
      .prepare(
        "INSERT INTO legal_chunks_fts(legal_chunks_fts, rowid, title, citation, text) VALUES('delete', @rowid, @title, @citation, @text)",
      )
      .run(stored);
    mut.prepare("DELETE FROM legal_chunks WHERE rowid = @rowid").run({ rowid: stored.rowid });
    mut.close();

    // Apres : 0 hit (postings purges), comptes egaux, integrite structurelle OK.
    expect(queryExternalContent(dbPath, "zorglubcontent")).toHaveLength(0);
    const nullCounts = externalContentCounts(dbPath);
    expect(nullCounts.fts).toBe(nullCounts.content);
    expect(nullCounts.content).toBe(0);
    expect(() => assertFtsIntegrity(dbPath)).not.toThrow();
    rmSync(dir, { recursive: true, force: true });
  });
});

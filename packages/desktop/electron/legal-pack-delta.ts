import { constants } from "node:fs";
import { cp, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import Database from "better-sqlite3-multiple-ciphers";

import { openLegalPackDb, resolveLegalPackKeyHex } from "@praxia/legal-knowledge";

import type { JurisdictionId } from "./legal-pack-manager.js";

export interface ApplyDeltaInput {
  /** Electron data root passed to the legal-pack manager. */
  dataRoot: string;
  jurisdictionId: JurisdictionId;
  /** Directory holding the verified delta artifacts (documents/chunks/citations/tombstones jsonl). */
  deltaDir: string;
  /** The version the delta upgrades to (e.g. "2026.06.02"). */
  toVersion: string;
  /** The full target manifest the client already fetched + verified for `toVersion`. */
  manifest: unknown;
}

export interface ApplyDeltaResult {
  jurisdictionId: JurisdictionId;
  version: string;
  previousVersion: string | null;
  activeDir: string;
}

interface InstallRecord {
  packId: string;
  jurisdictionId: JurisdictionId;
  version: string;
  activeDir: string;
  installedAt: string;
  previousVersion: string | null;
}

// The FTS5 virtual table written by the pack builder. The reader also tolerates a
// legacy `chunks_fts`; resolve the live name the same way before mutating.
const FTS_TABLE_CANDIDATES = ["legal_chunks_fts", "chunks_fts"] as const;
type FtsTable = (typeof FTS_TABLE_CANDIDATES)[number];

// Exact 13-column FTS insert order used by the builder
// (`createSearchSqliteIndex` in repository-writer.ts). `language` and `updatedAt`
// live in chunks.jsonl but are NOT columns on the FTS table — they are dropped here.
const FTS_INSERT_SQL =
  `INSERT INTO {{table}}
     (id, documentId, title, sourceId, sourceKind, jurisdictionId, citation, url, codeTitle, effectiveDate, articleNumber, decisionNumber, text)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

interface DeltaChunkRow {
  id: string;
  documentId: string;
  title: string;
  sourceId: string;
  sourceKind: string;
  jurisdictionId: string;
  citation: string;
  url: string;
  codeTitle: string | null;
  effectiveDate: string | null;
  articleNumber: string | null;
  decisionNumber: string | null;
  text: string;
}

/**
 * Applies a verified delta to the installed FTS index SAFELY: never mutates the
 * live active pack in place. All mutation happens on a fresh staged copy of the
 * active dir; the staged DB write runs in a single SQLite transaction; the jsonl
 * files are rewritten atomically (temp file + rename); and the staged dir is then
 * swapped into `active/` with an atomic directory rename (the prior active dir is
 * preserved under `rollback/`). If ANY step throws, the live active pack is left
 * byte-identical and the staging dir is cleaned up.
 */
export async function applyDelta(input: ApplyDeltaInput): Promise<ApplyDeltaResult> {
  const root = join(resolve(input.dataRoot), "legal-knowledge");
  const activeRoot = join(root, "active");
  const activeDir = join(activeRoot, input.jurisdictionId);

  const previous = await readInstallRecord(activeDir);
  if (previous === null) {
    throw new Error(`legal pack delta: no installed pack found at ${activeDir}`);
  }
  if (previous.jurisdictionId !== input.jurisdictionId) {
    throw new Error("legal pack delta: installed jurisdiction mismatch");
  }

  // Load delta payloads up front so a malformed delta fails BEFORE we touch disk.
  const deltaChunks = await readDeltaChunks(join(input.deltaDir, "chunks.jsonl"));
  const tombstonedIds = await readTombstoneDocumentIds(join(input.deltaDir, "tombstones.jsonl"));
  const deltaDocumentIds = await readJsonlFieldValues(join(input.deltaDir, "documents.jsonl"), "id");

  // Doc ids whose existing rows must be removed from the index + jsonl:
  // tombstoned (delete-only) ∪ delta documents (added∪updated: delete-then-reinsert).
  const removeIds = new Set<string>([...tombstonedIds, ...deltaDocumentIds]);

  const stagingRoot = join(root, "staging");
  const stagingDir = join(stagingRoot, `${previous.packId}-${input.toVersion}.delta-staging`);

  await mkdir(stagingRoot, { recursive: true });
  await rm(stagingDir, { recursive: true, force: true });

  try {
    // 1. Copy the current active dir to a fresh staging dir. Mutate the COPY only.
    // COPYFILE_FICLONE requests a reflink (copy-on-write) on APFS/btrfs — near-zero
    // disk cost for the ~40 GB jurisprudence tree. Falls back to a normal copy
    // automatically on filesystems that don't support it (no failure path added).
    await cp(activeDir, stagingDir, { recursive: true, mode: constants.COPYFILE_FICLONE });

    // 2. Mutate the staged FTS index in a single transaction.
    applyDeltaToSqlite(join(stagingDir, "search.sqlite"), removeIds, deltaChunks);

    // 3. Rewrite the staged jsonl atomically (remove tombstoned∪updated ids, append delta rows).
    await rewriteStagedJsonl({
      stagedPath: join(stagingDir, "documents.jsonl"),
      deltaPath: join(input.deltaDir, "documents.jsonl"),
      idField: "id",
      removeIds,
    });
    await rewriteStagedJsonl({
      stagedPath: join(stagingDir, "chunks.jsonl"),
      deltaPath: join(input.deltaDir, "chunks.jsonl"),
      idField: "documentId",
      removeIds,
    });
    await rewriteStagedJsonl({
      stagedPath: join(stagingDir, "citations.jsonl"),
      deltaPath: join(input.deltaDir, "citations.jsonl"),
      idField: "documentId",
      removeIds,
    });
    // toc.jsonl is intentionally left untouched (shared deduped container rows are
    // unsafe to delta; C0 documents this as known minor staleness).

    // 4. Refresh staged install-record.json + manifest.json to the new version.
    const newRecord: InstallRecord = {
      packId: previous.packId,
      jurisdictionId: input.jurisdictionId,
      version: input.toVersion,
      activeDir,
      installedAt: new Date().toISOString(),
      previousVersion: previous.version,
    };
    await atomicWriteFile(join(stagingDir, "install-record.json"), JSON.stringify(newRecord, null, 2));
    await atomicWriteFile(join(stagingDir, "manifest.json"), JSON.stringify(input.manifest, null, 2));

    // 5. Atomically swap staging → active, keeping the old active under rollback.
    await swapStagedIntoActive({ root, jurisdictionId: input.jurisdictionId, stagingDir, activeDir, previousVersion: previous.version });

    return {
      jurisdictionId: input.jurisdictionId,
      version: input.toVersion,
      previousVersion: previous.version,
      activeDir,
    };
  } catch (error) {
    // Leave the live active pack untouched; remove the partial staging dir.
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

function applyDeltaToSqlite(sqlitePath: string, removeIds: Set<string>, deltaChunks: DeltaChunkRow[]): void {
  // Le pack est chiffré au repos : ouvrir l'index AVEC la clé du coffre. Le delta
  // ne tourne que dans le backend post-unlock (clé présente) ; sans clé on échoue
  // loud plutôt que de muter un fichier illisible (le delta sera réessayé).
  const keyHex = resolveLegalPackKeyHex();
  if (keyHex === null) {
    throw new Error("legal pack delta: PRAXIA_DB_KEY required to open the encrypted index");
  }
  const db = openLegalPackDb(sqlitePath, { readonly: false, keyHex });
  if (db === null) {
    // Chiffré mais illisible avec la clé courante (clé fausse / corruption) ou fichier
    // absent : on échoue loud (le delta sera réessayé) plutôt que de muter à l'aveugle.
    throw new Error(`legal pack delta: cannot open encrypted index at ${sqlitePath}`);
  }
  try {
    const tx = db.transaction(() => {
      if (hasExternalContentTable(db)) {
        applyDeltaExternalContent(db, removeIds, deltaChunks);
      } else {
        applyDeltaAllInFts(db, removeIds, deltaChunks);
      }
    });
    tx();
  } finally {
    db.close();
  }
}

/** True when the index ships the modern external-content `legal_chunks` table. */
function hasExternalContentTable(db: Database.Database): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'legal_chunks'")
    .get() as { name: string } | undefined;
  return row !== undefined;
}

/**
 * External-content path. The FTS5 vtable stores ONLY postings for title/citation/text,
 * keyed on the content row's rowid. Mutating it requires the matching content rows:
 *  - DELETE: read the indexed values FIRST, then issue the FTS5 'delete' special with
 *    those exact values (otherwise the postings desync silently), then drop the content row.
 *  - INSERT: insert into `legal_chunks` (rowid auto), then index the new row by its rowid.
 */
function applyDeltaExternalContent(db: Database.Database, removeIds: Set<string>, deltaChunks: DeltaChunkRow[]): void {
  const selectRows = db.prepare(
    "SELECT rowid AS rowid, title, citation, text FROM legal_chunks WHERE documentId = ?",
  );
  const ftsDelete = db.prepare(
    "INSERT INTO legal_chunks_fts(legal_chunks_fts, rowid, title, citation, text) VALUES('delete', @rowid, @title, @citation, @text)",
  );
  const deleteContent = db.prepare("DELETE FROM legal_chunks WHERE rowid = @rowid");
  const insertContent = db.prepare(
    `INSERT INTO legal_chunks
       (id, documentId, title, sourceId, sourceKind, jurisdictionId, citation, url, codeTitle, effectiveDate, articleNumber, decisionNumber, text)
     VALUES (@id, @documentId, @title, @sourceId, @sourceKind, @jurisdictionId, @citation, @url, @codeTitle, @effectiveDate, @articleNumber, @decisionNumber, @text)`,
  );
  const insertFts = db.prepare(
    "INSERT INTO legal_chunks_fts(rowid, title, citation, text) VALUES(@rowid, @title, @citation, @text)",
  );

  for (const documentId of removeIds) {
    const rows = selectRows.all(documentId) as ExternalContentIndexedRow[];
    for (const row of rows) {
      ftsDelete.run({ rowid: row.rowid, title: row.title, citation: row.citation, text: row.text });
      deleteContent.run({ rowid: row.rowid });
    }
  }
  for (const chunk of deltaChunks) {
    const info = insertContent.run({
      id: chunk.id,
      documentId: chunk.documentId,
      title: chunk.title,
      sourceId: chunk.sourceId,
      sourceKind: chunk.sourceKind,
      jurisdictionId: chunk.jurisdictionId,
      citation: chunk.citation,
      url: chunk.url,
      codeTitle: chunk.codeTitle,
      effectiveDate: chunk.effectiveDate,
      articleNumber: chunk.articleNumber,
      decisionNumber: chunk.decisionNumber,
      text: chunk.text,
    });
    insertFts.run({
      rowid: Number(info.lastInsertRowid),
      title: chunk.title,
      citation: chunk.citation,
      text: chunk.text,
    });
  }
}

/**
 * Legacy all-in-fts path (older installed index where the FTS5 table carries all 13
 * columns directly). Kept byte-for-byte compatible with the original behaviour.
 */
function applyDeltaAllInFts(db: Database.Database, removeIds: Set<string>, deltaChunks: DeltaChunkRow[]): void {
  const table = resolveFtsTable(db);
  const deleteStmt = db.prepare(`DELETE FROM ${table} WHERE documentId = ?`);
  const insertStmt = db.prepare(FTS_INSERT_SQL.replace("{{table}}", table));

  for (const documentId of removeIds) {
    deleteStmt.run(documentId);
  }
  for (const chunk of deltaChunks) {
    insertStmt.run(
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
  }
}

interface ExternalContentIndexedRow {
  rowid: number;
  title: string | null;
  citation: string | null;
  text: string | null;
}

function resolveFtsTable(db: Database.Database): FtsTable {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE name IN ('legal_chunks_fts', 'chunks_fts')")
    .all() as { name: string }[];
  const names = new Set(rows.map((r) => r.name));
  for (const candidate of FTS_TABLE_CANDIDATES) {
    if (names.has(candidate)) return candidate;
  }
  throw new Error("legal pack delta: no FTS search table found in search.sqlite");
}

async function rewriteStagedJsonl(input: {
  stagedPath: string;
  deltaPath: string;
  idField: string;
  removeIds: Set<string>;
}): Promise<void> {
  const kept = await filterJsonlLines(input.stagedPath, input.idField, (value) => !input.removeIds.has(value));
  const appended = await readJsonlLines(input.deltaPath);
  const lines = [...kept, ...appended];
  const content = lines.length > 0 ? lines.join("\n") + "\n" : "";
  await atomicWriteFile(input.stagedPath, content);
}

/** Returns the trimmed lines of `path` whose `field` value passes `keep`. */
async function filterJsonlLines(path: string, field: string, keep: (value: string) => boolean): Promise<string[]> {
  const raw = await readFile(path, "utf8");
  const kept: string[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const row = JSON.parse(trimmed) as Record<string, unknown>;
    const value = row[field];
    if (typeof value === "string" && keep(value)) kept.push(trimmed);
  }
  return kept;
}

/** Returns the trimmed, parse-validated lines of `path` (empty array if absent). */
async function readJsonlLines(path: string): Promise<string[]> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch {
    return [];
  }
  const lines: string[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    JSON.parse(trimmed); // validate shape; throws on malformed input
    lines.push(trimmed);
  }
  return lines;
}

async function readJsonlFieldValues(path: string, field: string): Promise<string[]> {
  const raw = await readFile(path, "utf8");
  const values: string[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const row = JSON.parse(trimmed) as Record<string, unknown>;
    const value = row[field];
    if (typeof value === "string") values.push(value);
  }
  return values;
}

async function readTombstoneDocumentIds(path: string): Promise<string[]> {
  try {
    return await readJsonlFieldValues(path, "documentId");
  } catch {
    // A missing tombstones file is valid (a delta may carry no removals).
    return [];
  }
}

async function readDeltaChunks(path: string): Promise<DeltaChunkRow[]> {
  const raw = await readFile(path, "utf8");
  const chunks: DeltaChunkRow[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const row = JSON.parse(trimmed) as Record<string, unknown>;
    chunks.push(toDeltaChunkRow(row));
  }
  return chunks;
}

function toDeltaChunkRow(row: Record<string, unknown>): DeltaChunkRow {
  return {
    id: expectString(row.id, "chunk.id"),
    documentId: expectString(row.documentId, "chunk.documentId"),
    title: expectString(row.title, "chunk.title"),
    sourceId: expectString(row.sourceId, "chunk.sourceId"),
    sourceKind: expectString(row.sourceKind, "chunk.sourceKind"),
    jurisdictionId: expectString(row.jurisdictionId, "chunk.jurisdictionId"),
    citation: expectString(row.citation, "chunk.citation"),
    url: expectString(row.url, "chunk.url"),
    codeTitle: nullableString(row.codeTitle),
    effectiveDate: nullableString(row.effectiveDate),
    articleNumber: nullableString(row.articleNumber),
    decisionNumber: nullableString(row.decisionNumber),
    text: expectString(row.text, "chunk.text"),
  };
}

function expectString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`legal pack delta: ${label} must be a non-empty string`);
  }
  return value;
}

function nullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new Error("legal pack delta: expected a string or null");
  }
  return value;
}

async function readInstallRecord(activeDir: string): Promise<InstallRecord | null> {
  try {
    const parsed = JSON.parse(await readFile(join(activeDir, "install-record.json"), "utf8")) as Partial<InstallRecord>;
    if (
      typeof parsed.packId !== "string" ||
      typeof parsed.jurisdictionId !== "string" ||
      typeof parsed.version !== "string" ||
      typeof parsed.activeDir !== "string" ||
      typeof parsed.installedAt !== "string"
    ) {
      return null;
    }
    return {
      packId: parsed.packId,
      jurisdictionId: parsed.jurisdictionId,
      version: parsed.version,
      activeDir: parsed.activeDir,
      installedAt: parsed.installedAt,
      previousVersion: parsed.previousVersion ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Atomic per-file write: write to a sibling temp file, then rename over the
 * target (rename is atomic on the same filesystem).
 */
async function atomicWriteFile(targetPath: string, content: string): Promise<void> {
  const tempPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tempPath, content, "utf8");
  await rename(tempPath, targetPath);
}

async function swapStagedIntoActive(input: {
  root: string;
  jurisdictionId: JurisdictionId;
  stagingDir: string;
  activeDir: string;
  previousVersion: string;
}): Promise<void> {
  const rollbackRoot = join(input.root, "rollback", input.jurisdictionId);
  await mkdir(rollbackRoot, { recursive: true });
  const rollbackDir = join(rollbackRoot, input.previousVersion);
  await rm(rollbackDir, { recursive: true, force: true });

  // Move the current active dir aside (rollback), then promote staging to active.
  await rename(input.activeDir, rollbackDir);
  try {
    await rename(input.stagingDir, input.activeDir);
  } catch (error) {
    // Best-effort restore of the prior active dir if promotion fails.
    await rename(rollbackDir, input.activeDir).catch(() => undefined);
    throw error;
  }
}

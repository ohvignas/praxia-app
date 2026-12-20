// SQLite-backed vector store. Brute-force cosine similarity — sufficient
// for per-case scale (typically <10K chunks).

import { existsSync } from "node:fs";
import { mkdir, rename, unlink } from "node:fs/promises";
import { join } from "node:path";

import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

import { openEncryptedIndexDbWithMigration } from "./encrypted-index-db.js";
import type { PraxiaDocumentChunk, PraxiaEvidenceHit } from "./document-model.js";
import type { CaseVectorRetriever } from "./vector-retrieval.js";
import type { EmbeddingClient } from "./embedding-client.js";
import { createQueryEmbeddingCache } from "./query-embedding-cache.js";
import { PIECE_EXCERPT_CHARS } from "./case-retrieval.js";

export const VECTOR_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS chunk_vectors (
    chunk_id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    source_root_name TEXT NOT NULL,
    source_relative_path TEXT NOT NULL,
    page_start INTEGER,
    page_end INTEGER,
    heading_path_json TEXT NOT NULL,
    text TEXT NOT NULL,
    embedding BLOB NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_chunk_vectors_case ON chunk_vectors(case_id);
  CREATE INDEX IF NOT EXISTS idx_chunk_vectors_doc ON chunk_vectors(document_id);
`;

export interface VectorIndexOptions {
  dataDir: string;
  embeddingClient: EmbeddingClient;
}

function isCorruptSqliteError(error: unknown): boolean {
  let current: unknown = error;
  while (current instanceof Error) {
    const code = (current as NodeJS.ErrnoException).code;
    if (
      code === "SQLITE_NOTADB" ||
      code === "SQLITE_CORRUPT" ||
      /file is not a database|database disk image is malformed|file may be corrupted/i.test(current.message)
    ) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

async function unlinkIfExists(path: string): Promise<void> {
  try {
    await unlink(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

async function quarantineCorruptVectorDb(dbPath: string): Promise<void> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  try {
    await rename(dbPath, `${dbPath}.corrupt-${stamp}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  await unlinkIfExists(`${dbPath}-wal`);
  await unlinkIfExists(`${dbPath}-shm`);
  await unlinkIfExists(`${dbPath}-journal`);
}

const VECTOR_FORMAT_VERSION = 2; // 0/legacy = float64 non normalisé ; 2 = float32 L2-normalisé

/**
 * Migre le format des embeddings au besoin : float64 non normalisé (legacy,
 * user_version < 2) → float32 L2-normalisé. Re-packing d'octets déterministe,
 * SANS ré-embed. Idempotent (gardé par user_version), atomique (transaction).
 */
function migrateVectorFormat(db: DatabaseType): void {
  // Garde externe bon marché : éviter une transaction d'écriture à chaque open
  // une fois la migration faite.
  if ((db.pragma("user_version", { simple: true }) as number) >= VECTOR_FORMAT_VERSION) return;

  const update = db.prepare("UPDATE chunk_vectors SET embedding = @embedding WHERE chunk_id = @chunk_id");

  const tx = db.transaction(() => {
    // RE-CHECK sous le write-lock : si une autre connexion a migré entre la garde
    // externe et ici, NE PAS repacker (sinon on relirait du float32 comme float64
    // → corruption). IMMEDIATE garantit que ce check lit sous verrou exclusif.
    if ((db.pragma("user_version", { simple: true }) as number) >= VECTOR_FORMAT_VERSION) return;
    const rows = db
      .prepare("SELECT chunk_id, embedding FROM chunk_vectors")
      .all() as Array<{ chunk_id: string; embedding: Buffer }>;
    for (const row of rows) {
      const legacy = blobToFloat64(row.embedding); // ancien format 8 o/dim
      update.run({ chunk_id: row.chunk_id, embedding: float32ToBlob(normalizeL2(legacy)) });
    }
    db.pragma(`user_version = ${VECTOR_FORMAT_VERSION}`);
  });
  tx.immediate();
}

function openInitializedVectorDb(dbPath: string): DatabaseType {
  const db = openEncryptedIndexDbWithMigration({
    path: dbPath,
    schemaSql: VECTOR_SCHEMA_SQL,
    tablesToCopy: ["chunk_vectors"],
  });

  try {
    db.pragma("journal_mode = WAL");
    db.pragma("busy_timeout = 5000"); // migration concurrente : attendre plutôt que SQLITE_BUSY
    db.exec(VECTOR_SCHEMA_SQL);
    migrateVectorFormat(db);
    db.prepare("SELECT COUNT(*) FROM chunk_vectors").get();
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

async function openRecoveringVectorDb(dbPath: string): Promise<DatabaseType> {
  try {
    return openInitializedVectorDb(dbPath);
  } catch (error) {
    if (!isCorruptSqliteError(error)) throw error;
    await quarantineCorruptVectorDb(dbPath);
    return openInitializedVectorDb(dbPath);
  }
}

export async function createVectorIndex(options: VectorIndexOptions): Promise<CaseVectorRetriever> {
  const dbDir = join(options.dataDir, "search");
  await mkdir(dbDir, { recursive: true });
  const dbPath = join(dbDir, "chunk-vectors.sqlite");

  const db = await openRecoveringVectorDb(dbPath);

  // Cache LRU des embeddings de requête — scoped par instance de vector-index.
  // Seul le chemin `search` est caché ; `upsertChunks` passe par embedBatch directement.
  const cachedEmbed = createQueryEmbeddingCache((q) => options.embeddingClient.embed(q));

  const upsertStmt = db.prepare(`
    INSERT OR REPLACE INTO chunk_vectors
      (chunk_id, case_id, document_id, source_root_name, source_relative_path,
       page_start, page_end, heading_path_json, text, embedding, updated_at)
    VALUES
      (@chunk_id, @case_id, @document_id, @source_root_name, @source_relative_path,
       @page_start, @page_end, @heading_path_json, @text, @embedding, @updated_at)
  `);

  const searchStmt = db.prepare(`
    SELECT chunk_id, case_id, document_id, source_root_name, source_relative_path,
           page_start, page_end, heading_path_json, text, embedding
    FROM chunk_vectors
    WHERE case_id = @case_id
  `);

  const deleteByDocStmt = db.prepare(`
    DELETE FROM chunk_vectors WHERE document_id = @document_id
  `);

  return {
    async upsertChunks(chunks: PraxiaDocumentChunk[]): Promise<void> {
      if (chunks.length === 0) return;

      // On embarque le texte contextualisé s'il existe (contextual retrieval) ;
      // la colonne `text` stockée reste l'original — les snippets affichés ne
      // montrent jamais le préfixe « [Contexte: …] ».
      const texts = chunks.map((c) => c.indexText ?? c.text);
      const embeddings = await options.embeddingClient.embedBatch(texts);
      const now = new Date().toISOString();

      const tx = db.transaction(() => {
        // Delete-before-insert par document : un upsert reçoit l'ensemble COMPLET
        // des chunks d'un document. Sans purge, une ré-ingestion produisant moins
        // de chunks laisserait les anciens (vecteurs fantômes qui remontent encore).
        const documentIds = new Set(chunks.map((c) => c.documentId));
        for (const documentId of documentIds) {
          deleteByDocStmt.run({ document_id: documentId });
        }
        for (let i = 0; i < chunks.length; i++) {
          const chunk = chunks[i]!;
          const embeddingBlob = float32ToBlob(normalizeL2(embeddings[i]!));
          upsertStmt.run({
            chunk_id: chunk.id,
            case_id: chunk.caseId,
            document_id: chunk.documentId,
            source_root_name: chunk.sourceRootName,
            source_relative_path: chunk.sourceRelativePath,
            page_start: chunk.pageStart,
            page_end: chunk.pageEnd,
            heading_path_json: JSON.stringify(chunk.headingPath),
            text: chunk.text,
            embedding: embeddingBlob,
            updated_at: now,
          });
        }
      });
      tx();
    },

    async search(args: { caseId: string; query: string; limit: number }): Promise<PraxiaEvidenceHit[]> {
      const rows = searchStmt.all({ case_id: args.caseId }) as VectorRow[];
      if (rows.length === 0) return [];

      const queryEmbedding = await cachedEmbed(args.query);
      const storedDim = rows[0]!.embedding.length / 4; // float32 → 4 octets/dim
      if (queryEmbedding.length !== storedDim) {
        throw new Error(
          `[vector-index] dimension d'embedding incohérente : requête ${queryEmbedding.length} vs index ${storedDim}. ` +
            `Le modèle d'embedding a probablement changé — ré-indexation du dossier requise.`,
        );
      }

      // Vecteurs stockés normalisés (L2) → le cosinus se réduit à un dot-product
      // sur la requête normalisée (~2× plus rapide : plus de norme recalculée par chunk).
      const queryNorm = normalizeL2(queryEmbedding);
      const scored = rows.map((row) => {
        const storedEmbedding = blobToFloat32(row.embedding);
        return { row, score: dotProduct(queryNorm, storedEmbedding) };
      });

      scored.sort((a, b) => b.score - a.score);

      return scored.slice(0, args.limit).map((entry) => ({
        chunkId: entry.row.chunk_id,
        caseId: entry.row.case_id,
        documentId: entry.row.document_id,
        sourceLabel: sourceLabel(entry.row.source_root_name, entry.row.source_relative_path),
        pageRange: formatPageRange(entry.row.page_start, entry.row.page_end),
        headingPath: parseHeadingPath(entry.row.heading_path_json),
        snippet: entry.row.text.slice(0, PIECE_EXCERPT_CHARS),
        score: entry.score,
        retrievalMode: "vector",
      }));
    },
  };
}

/**
 * Purge toutes les lignes vectorielles d'un document du store chiffré.
 *
 * Autonome : pas de client d'embedding requis (supprimer une pièce ne doit pas
 * dépendre d'Ollama). Le store est écrit par une instance `createVectorIndex`
 * séparée (worker/backfill), jamais via le retriever null du chemin de
 * suppression — d'où cette purge directe. `documentId === sha256 ===
 * chunk_vectors.document_id` (cf. documents.ts:113,589).
 */
export async function removeDocumentVectors(dataDir: string, documentId: string): Promise<void> {
  const dbPath = join(dataDir, "search", "chunk-vectors.sqlite");
  if (!existsSync(dbPath)) return; // aucun vecteur écrit pour ce dataDir
  const db = await openRecoveringVectorDb(dbPath);
  try {
    db.prepare(`DELETE FROM chunk_vectors WHERE document_id = @document_id`).run({
      document_id: documentId,
    });
  } finally {
    db.close();
  }
}

interface VectorRow {
  chunk_id: string;
  case_id: string;
  document_id: string;
  source_root_name: string;
  source_relative_path: string;
  page_start: number | null;
  page_end: number | null;
  heading_path_json: string;
  text: string;
  embedding: Buffer;
}

/** Pack float64[] → Buffer (little-endian). */
export function float64ToBlob(vec: number[]): Buffer {
  const buf = Buffer.alloc(vec.length * 8);
  for (let i = 0; i < vec.length; i++) {
    buf.writeDoubleLE(vec[i]!, i * 8);
  }
  return buf;
}

/** Unpack Buffer → float64[]. */
export function blobToFloat64(buf: Buffer): number[] {
  const len = buf.length / 8;
  const vec = new Array<number>(len);
  for (let i = 0; i < len; i++) {
    vec[i] = buf.readDoubleLE(i * 8);
  }
  return vec;
}

/** Pack float32[] → Buffer (little-endian, 4 o/dim). */
export function float32ToBlob(vec: number[]): Buffer {
  const buf = Buffer.alloc(vec.length * 4);
  for (let i = 0; i < vec.length; i++) buf.writeFloatLE(vec[i]!, i * 4);
  return buf;
}

/** Unpack Buffer → float32[] (number[]). */
export function blobToFloat32(buf: Buffer): number[] {
  const len = buf.length / 4;
  const vec = new Array<number>(len);
  for (let i = 0; i < len; i++) vec[i] = buf.readFloatLE(i * 4);
  return vec;
}

/** Normalise L2 (vecteur unitaire). Un vecteur nul est renvoyé inchangé (pas de division par 0). */
export function normalizeL2(vec: number[]): number[] {
  let norm = 0;
  for (const v of vec) norm += v * v;
  norm = Math.sqrt(norm);
  if (norm === 0) return vec.slice();
  return vec.map((v) => v / norm);
}

function dotProduct(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error(`[vector-index] dimensions incompatibles : ${a.length} vs ${b.length}`);
  }
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i]! * b[i]!;
  return dot;
}

function sourceLabel(rootName: string, relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, "/");
  if (rootName === normalized) return rootName;
  return `${rootName}/${normalized}`;
}

function formatPageRange(start: number | null, end: number | null): string | null {
  if (start === null) return null;
  if (end === null || end === start) return `p. ${start}`;
  return `pp. ${start}-${end}`;
}

function parseHeadingPath(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
}

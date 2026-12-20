import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { openEncryptedIndexDbWithMigration } from "./encrypted-index-db.js";
import type { PraxiaDocumentChunk } from "./document-model.js";

export interface CaseSearchIndex {
  upsertChunks(chunks: PraxiaDocumentChunk[]): void;
  removeByDocument(documentId: string): void;
  search(caseId: string, query: string, limit: number): SearchRow[];
  /** Même FTS, restreint à un ensemble d'affaires (recherche transverse). */
  searchAcrossCases(
    caseIds: readonly string[],
    query: string,
    limit: number,
    /** `throwOnError` : une erreur FTS/SQL remonte au lieu de donner une liste vide. */
    options?: { phrase?: boolean; throwOnError?: boolean },
  ): SearchRow[];
  close(): void;
}

export interface SearchRow {
  id: string;
  case_id: string;
  document_id: string;
  source_root_name: string;
  source_relative_path: string;
  page_start: number | null;
  page_end: number | null;
  heading_path_json: string;
  text: string;
  snippet: string;
  rank: number;
}

export const SEARCH_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS case_chunks (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    source_root_name TEXT NOT NULL,
    source_relative_path TEXT NOT NULL,
    page_start INTEGER,
    page_end INTEGER,
    heading_path_json TEXT NOT NULL,
    text TEXT NOT NULL,
    token_estimate INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_case_chunks_case_id ON case_chunks(case_id);
  CREATE INDEX IF NOT EXISTS idx_case_chunks_document_id ON case_chunks(document_id);

  CREATE VIRTUAL TABLE IF NOT EXISTS case_chunks_fts USING fts5(
    id UNINDEXED,
    case_id UNINDEXED,
    source_label,
    heading_text,
    text,
    tokenize='unicode61 remove_diacritics 2'
  );
`;


export async function openCaseSearchIndex(dataDir: string, key: Buffer): Promise<CaseSearchIndex> {
  const dbDir = join(dataDir, "search");
  await mkdir(dbDir, { recursive: true });
  const dbPath = join(dbDir, "case-chunks.sqlite");

  const db = openEncryptedIndexDbWithMigration({
    path: dbPath,
    schemaSql: SEARCH_SCHEMA_SQL,
    tablesToCopy: ["case_chunks", "case_chunks_fts"],
    explicitKey: key,
  });
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  db.exec(SEARCH_SCHEMA_SQL);

  const insertChunk = db.prepare(`
    INSERT OR REPLACE INTO case_chunks
      (id, case_id, document_id, source_root_name, source_relative_path, page_start, page_end, heading_path_json, text, token_estimate, sha256, updated_at)
    VALUES
      (@id, @case_id, @document_id, @source_root_name, @source_relative_path, @page_start, @page_end, @heading_path_json, @text, @token_estimate, @sha256, @updated_at)
  `);

  const deleteFtsById = db.prepare(`DELETE FROM case_chunks_fts WHERE id = @id`);

  const insertFts = db.prepare(`
    INSERT INTO case_chunks_fts (id, case_id, source_label, heading_text, text)
    VALUES (@id, @case_id, @source_label, @heading_text, @text)
  `);

  const deleteChunksByDoc = db.prepare(`DELETE FROM case_chunks WHERE document_id = @document_id`);
  const selectIdsByDoc = db.prepare(`SELECT id FROM case_chunks WHERE document_id = @document_id`);

  const searchQuery = db.prepare(`
    SELECT
      c.id, c.case_id, c.document_id,
      c.source_root_name, c.source_relative_path,
      c.page_start, c.page_end,
      c.heading_path_json, c.text,
      snippet(case_chunks_fts, 4, '', '', '…', 32) AS snippet,
      rank
    FROM case_chunks_fts f
    JOIN case_chunks c ON c.id = f.id
    WHERE case_chunks_fts MATCH @query
      AND c.case_id = @case_id
    ORDER BY rank
    LIMIT @limit
  `);

  function sourceLabel(rootName: string, relativePath: string): string {
    const normalized = relativePath.replace(/\\/g, "/");
    if (rootName === normalized) return rootName;
    return `${rootName}/${normalized}`;
  }

  return {
    upsertChunks(chunks: PraxiaDocumentChunk[]) {
      const now = new Date().toISOString();
      const tx = db.transaction(() => {
        for (const chunk of chunks) {
          deleteFtsById.run({ id: chunk.id });
          insertChunk.run({
            id: chunk.id,
            case_id: chunk.caseId,
            document_id: chunk.documentId,
            source_root_name: chunk.sourceRootName,
            source_relative_path: chunk.sourceRelativePath,
            page_start: chunk.pageStart,
            page_end: chunk.pageEnd,
            heading_path_json: JSON.stringify(chunk.headingPath),
            text: chunk.text,
            token_estimate: chunk.tokenEstimate,
            sha256: chunk.sha256,
            updated_at: now,
          });
          insertFts.run({
            id: chunk.id,
            case_id: chunk.caseId,
            source_label: sourceLabel(chunk.sourceRootName, chunk.sourceRelativePath),
            heading_text: chunk.headingPath.join(" > "),
            // FTS indexe le texte contextualisé s'il existe (contextual retrieval) ;
            // case_chunks.text reste l'original pour l'affichage. Tradeoff assumé :
            // si le match FTS tombe dans le préfixe, le snippet peut montrer
            // « [Contexte: … » — inoffensif, voire informatif.
            text: chunk.indexText ?? chunk.text,
          });
        }
      });
      tx();
    },

    removeByDocument(documentId: string) {
      const tx = db.transaction(() => {
        const rows = selectIdsByDoc.all({ document_id: documentId }) as Array<{ id: string }>;
        for (const row of rows) {
          deleteFtsById.run({ id: row.id });
        }
        deleteChunksByDoc.run({ document_id: documentId });
      });
      tx();
    },

    search(caseId: string, query: string, limit: number): SearchRow[] {
      const ftsQuery = tokenizeForFts(query);
      if (!ftsQuery) return [];
      try {
        return searchQuery.all({ query: ftsQuery, case_id: caseId, limit }) as SearchRow[];
      } catch {
        return [];
      }
    },

    searchAcrossCases(
      caseIds: readonly string[],
      query: string,
      limit: number,
      options?: { phrase?: boolean; throwOnError?: boolean },
    ): SearchRow[] {
      const ftsQuery = tokenizeForFts(query, options?.phrase === true);
      if (!ftsQuery || caseIds.length === 0) return [];
      try {
        const placeholders = caseIds.map(() => "?").join(", ");
        const stmt = db.prepare(`
          SELECT
            c.id, c.case_id, c.document_id,
            c.source_root_name, c.source_relative_path,
            c.page_start, c.page_end,
            c.heading_path_json, c.text,
            snippet(case_chunks_fts, 4, '', '', '…', 32) AS snippet,
            rank
          FROM case_chunks_fts f
          JOIN case_chunks c ON c.id = f.id
          WHERE case_chunks_fts MATCH ?
            AND c.case_id IN (${placeholders})
          ORDER BY rank
          LIMIT ?
        `);
        return stmt.all(ftsQuery, ...caseIds, limit) as SearchRow[];
      } catch (error) {
        if (options?.throwOnError) throw error;
        return [];
      }
    },

    close() {
      db.close();
    },
  };
}

// `phrase` : les mots doivent apparaître à la suite, dans l'ordre (phrase exacte FTS5).
function tokenizeForFts(query: string, phrase = false): string {
  const tokens = query
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return "";
  if (phrase) return `"${tokens.join(" ")}"`;
  return tokens.map((t) => `"${t}"`).join(" OR ");
}

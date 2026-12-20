import { createReadStream } from "node:fs";

import Database from "better-sqlite3-multiple-ciphers";

import { iterateJsonlLines } from "./jsonl-lines.js";

import type { JurisdictionId, LegalSourceKind } from "./types.js";

/**
 * One FTS5 search row. Mirrors the chunk rows written to chunks.jsonl by the
 * pack builder (repository-writer's SearchIndexChunkRow) so the same data can
 * be indexed client-side and read by the runtime legal-search engine.
 */
export interface SearchIndexChunkRow {
  readonly id: string;
  readonly documentId: string;
  readonly title: string;
  readonly sourceId: string;
  readonly sourceKind: LegalSourceKind;
  readonly jurisdictionId: JurisdictionId;
  readonly citation: string;
  readonly url: string;
  readonly language: string;
  readonly effectiveDate: string | null;
  readonly updatedAt: string;
  readonly codeTitle: string | null;
  readonly articleNumber: string | null;
  readonly decisionNumber: string | null;
  readonly text: string;
}

export interface LegalSearchSqliteWriter {
  insert(row: SearchIndexChunkRow): void;
  finish(): void;
  abort(): void;
}

/**
 * Open a writable FTS5 `legal_chunks_fts` index at `sqlitePath`. The schema,
 * PRAGMAs and prepared insert are kept byte-for-byte in sync with the pack
 * builder (repository-writer's createSearchSqliteIndex) so the runtime reader
 * (legal-search.ts) queries the same table/columns. Inserts run inside a single
 * transaction; call finish() to commit+optimize or abort() to roll back.
 */
export function createLegalSearchSqlite(
  sqlitePath: string,
  options: { hexKey?: string } = {},
): LegalSearchSqliteWriter {
  const db = new Database(sqlitePath);
  // Chiffré-dès-la-1re-page : quand une clé est fournie, on pose la séquence
  // SQLCipher AVANT toute DDL → chaque page est écrite chiffrée, sans rekey ni
  // journal (journal_mode=OFF plus bas). Le serveur bâtit ainsi l'index déjà
  // chiffré (clé pack fixe), le client le lit tel quel — plus de rekey in-place
  // côté client, plus de journal de rollback multi-Go qui saturait le disque.
  // ORDRE CAP — cipher AVANT key.
  if (options.hexKey !== undefined) {
    db.pragma("cipher='sqlcipher'");
    db.pragma(`hexkey='${options.hexKey}'`);
  }
  // PRAGMAs de build en masse : l'index est un fichier DÉRIVÉ, reconstruit dans
  // un staging atomique (jeté en cas d'échec). On peut donc supprimer toute la
  // durabilité pendant la construction — c'est elle qui dominait le temps
  // d'install (profil : `pagerStress` + journal rollback multi-Go + fsync par
  // page). Doit être posé AVANT toute écriture ; `page_size` avant toute table.
  db.pragma("page_size = 8192"); // pages plus grosses → moins d'écritures, b-tree plus plat
  db.pragma("journal_mode = OFF"); // pas de journal rollback (≈ -4 Go d'I/O + le fichier journal)
  db.pragma("synchronous = OFF"); // pas de fsync pendant le build
  db.pragma("temp_store = MEMORY"); // tris/merges FTS en RAM
  db.pragma("cache_size = -131072"); // 128 Mo de cache pages (RAM partagée avec le modèle)
  // External-content FTS5 : le texte vit dans la table normale `legal_chunks`,
  // et la vtable ne stocke QUE les postings de title/citation/text. Évite la
  // table cachée `%_content` qui recopiait tout le texte (index ≈ 17,6 Go).
  // Le runtime (legal-search.ts) lit les colonnes affichables depuis
  // `legal_chunks` via JOIN sur rowid.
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
      prefix = '2 3 4',
      tokenize = 'unicode61 remove_diacritics 2'
    );
    BEGIN;
  `);
  const insertContent = db.prepare(
    `INSERT INTO legal_chunks
       (id, documentId, title, sourceId, sourceKind, jurisdictionId, citation, url, codeTitle, effectiveDate, articleNumber, decisionNumber, text)
     VALUES (@id, @documentId, @title, @sourceId, @sourceKind, @jurisdictionId, @citation, @url, @codeTitle, @effectiveDate, @articleNumber, @decisionNumber, @text)`,
  );
  const insertFts = db.prepare(
    `INSERT INTO legal_chunks_fts (rowid, title, citation, text) VALUES (@rowid, @title, @citation, @text)`,
  );
  let closed = false;

  return {
    insert(row) {
      const info = insertContent.run({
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
      insertFts.run({
        rowid: Number(info.lastInsertRowid),
        title: row.title,
        citation: row.citation,
        text: row.text,
      });
    },
    finish() {
      if (closed) return;
      db.exec("COMMIT; INSERT INTO legal_chunks_fts(legal_chunks_fts) VALUES('optimize');");
      db.close();
      closed = true;
    },
    abort() {
      if (closed) return;
      try {
        db.exec("ROLLBACK;");
      } catch {
        // Best-effort cleanup after a prior build error.
      }
      db.close();
      closed = true;
    },
  };
}

export interface BuildSearchSqliteOptions {
  /** Cède l'event loop tous les N inserts (build de fond non bloquant). 0 = jamais. */
  yieldEveryN?: number;
  /** Pause de cession en ms à chaque palier. */
  yieldMs?: number;
  /** Progression : nb de lignes insérées, appelée à chaque palier + à la fin. */
  onProgress?: (inserted: number) => void;
  /** Clé SQLCipher (64 hex) : bâtit l'index chiffré-dès-la-1re-page. Absente = plaintext. */
  hexKey?: string;
}

/**
 * Build a `legal_chunks_fts` search index at `sqlitePath` by streaming a
 * `chunks.jsonl` file line by line. Each non-empty line is parsed as a
 * SearchIndexChunkRow and inserted. On any error the partial index is rolled
 * back (abort) and the error is rethrown.
 *
 * Pass `options.yieldEveryN` (default 50 000) to cooperatively yield the event
 * loop during background builds so the app UI stays responsive.
 */
export async function buildLegalSearchSqliteFromChunks(
  chunksPath: string,
  sqlitePath: string,
  options: BuildSearchSqliteOptions = {},
): Promise<void> {
  const yieldEveryN = options.yieldEveryN ?? 50_000;
  const yieldMs = options.yieldMs ?? 15;
  const { onProgress } = options;

  const writer = createLegalSearchSqlite(
    sqlitePath,
    options.hexKey !== undefined ? { hexKey: options.hexKey } : {},
  );
  try {
    const lines = iterateJsonlLines(createReadStream(chunksPath, { encoding: "utf8" }));
    let inserted = 0;
    for await (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      writer.insert(JSON.parse(trimmed) as SearchIndexChunkRow);
      inserted += 1;
      if (yieldEveryN > 0 && inserted % yieldEveryN === 0) {
        onProgress?.(inserted);
        await new Promise<void>((r) => setTimeout(r, yieldMs));
      }
    }
    writer.finish();
    onProgress?.(inserted);
  } catch (error) {
    writer.abort();
    throw error;
  }
}

import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

import { quantizeInt8ToBuffer } from "./int8-quantize.js";
import { openLegalPackDb } from "./legal-pack-db.js";

const VECTOR_DIM = 1024;

export interface DenseHit {
  /** rowid de legal_chunks (== rowid de legal_chunks_vec). Toujours un number JS. */
  rowid: number;
  /** distance vec0 (croissante = moins pertinent). */
  distance: number;
}

export type EmbedQuery = (query: string) => Promise<number[]>;

export interface LegalVectorSearchDeps {
  embedQuery: EmbedQuery;
  /** Chemin de l'extension vec0 ; défaut PRAXIA_SQLITE_VEC_PATH. */
  vecExtensionPath?: string;
  /** Clé hex64 ; défaut PRAXIA_DB_KEY. Contrat canonique : la clé circule en hex. */
  keyHex?: string;
}

/**
 * KNN dense sur le pack chiffré. Embed la requête (bge-m3) → quantize int8 (module
 * partagé, query==stored byte-identique) → vec0 `MATCH ... AND k = ?`. TOUTE
 * absence (extension, table, embed, dimension, clé) dégrade en `[]` — jamais
 * d'exception propagée (les 12 lecteurs continuent en FTS-only). L'open passe par
 * `openLegalPackDb` (Plan A) : il pose la séquence PRAGMA chiffrée, charge
 * l'extension vec0 (`loadVecExtension`), et retourne `null` en fail-safe si la clé
 * est absente/invalide ou le fichier absent.
 */
export async function legalVectorSearch(input: {
  sqlitePath: string;
  query: string;
  k: number;
  deps: LegalVectorSearchDeps;
}): Promise<DenseHit[]> {
  let queryVec: number[];
  try {
    queryVec = await input.deps.embedQuery(input.query);
  } catch {
    return []; // bge-m3 absent / Ollama down → FTS-only
  }
  if (!Array.isArray(queryVec) || queryVec.length !== VECTOR_DIM) return [];

  const db = openLegalPackDb(input.sqlitePath, {
    readonly: true,
    loadVecExtension: true,
    ...(input.deps.keyHex !== undefined ? { keyHex: input.deps.keyHex } : {}),
    ...(input.deps.vecExtensionPath !== undefined
      ? { vecExtensionPath: input.deps.vecExtensionPath }
      : {}),
  });
  if (db === null) return []; // clé absente / fichier absent → FTS-only

  try {
    if (!hasVecTable(db)) return [];
    const queryBlob = quantizeInt8ToBuffer(queryVec);
    const rows = db
      .prepare(
        `SELECT rowid, distance
         FROM legal_chunks_vec
         WHERE embedding MATCH vec_int8(?) AND k = ?
         ORDER BY distance`,
      )
      .all(queryBlob, input.k) as Array<{ rowid: number | bigint; distance: number }>;
    const hits: DenseHit[] = [];
    for (const row of rows) {
      // vec0 sous multiple-ciphers peut rendre le rowid en BigInt : normaliser en
      // number pour l'aval (la fusion + l'hydratation legal_chunks par rowid).
      hits.push({ rowid: Number(row.rowid), distance: row.distance });
    }
    return hits;
  } catch {
    return []; // requête vec0 invalide (extension absente, vtable corrompue) → FTS-only
  } finally {
    db.close();
  }
}

function hasVecTable(db: DatabaseType): boolean {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE name = 'legal_chunks_vec'").get();
  return row != null;
}

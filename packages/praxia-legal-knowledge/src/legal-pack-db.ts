// Ouverture chiffrée du pack juridique (SQLCipher via multiple-ciphers).
//
// Signature CANONIQUE (réconcilie Plan A ↔ Plan B-client) :
//   openLegalPackDb(path, options?) -> Database | null
// Retourne null (FAIL-SAFE, jamais throw) si la clé est absente/invalide OU si le
// fichier est absent. Self-contained : aucune dépendance @praxia/storage ; le driver
// (et sqlite-vec) sont importés via createRequire (paquet ESM ; pattern prouvé
// library-stats.ts:7).
//
// Séquence PRAGMA copiée À L'IDENTIQUE de praxia-storage/src/encrypted-db.ts:49-50 :
// cipher='sqlcipher' PUIS hexkey='<hex64>' PUIS une lecture concrète du header
// (user_version) pour que la clé fausse échoue ICI et pas au 1er SELECT.
//
// La clé est le PRAXIA_DB_KEY du backend (cf. main.ts:420). NE JAMAIS la logger.
import { closeSync, existsSync, openSync, readSync } from "node:fs";
import { createRequire } from "node:module";

import type DatabaseConstructor from "better-sqlite3-multiple-ciphers";

/** Type d'instance du driver (DB chiffrée ou non). */
export type Database = DatabaseConstructor.Database;

// Paquet ESM : require natif via createRequire (pattern prouvé library-stats.ts:140-144).
// `as typeof DatabaseConstructor` redonne le typage complet (constructeur + .Database).
const requireCjs = createRequire(import.meta.url);
const Database = requireCjs("better-sqlite3-multiple-ciphers") as typeof DatabaseConstructor;
const requireSqliteVec = (): { getLoadablePath(): string } =>
  requireCjs("sqlite-vec") as { getLoadablePath(): string };

/** Erreur typée : clé absente/mal formée, ou ouverture chiffrée échouée. */
export class LegalPackKeyError extends Error {
  public override readonly cause?: unknown;
  constructor(message: string, cause?: unknown) {
    super(`[legal-pack-db] ${message}`);
    this.name = "LegalPackKeyError";
    if (cause !== undefined) this.cause = cause;
  }
}

/**
 * Résout la clé hex (64 caractères). Retourne `null` si la clé est SIMPLEMENT
 * absente (pack non monté / backend sans clé) — le caller dégrade alors en [].
 * Throw `LegalPackKeyError` si une clé est présente mais mal formée (état corrompu
 * qu'il vaut mieux ne pas masquer).
 */
export function resolveLegalPackKeyHex(explicit?: string): string | null {
  const keyHex = (explicit ?? process.env.PRAXIA_DB_KEY)?.trim();
  if (!keyHex) return null;
  if (keyHex.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    throw new LegalPackKeyError("PRAXIA_DB_KEY must be 64 hex characters (a 32-byte key)");
  }
  return keyHex;
}

/**
 * Résout la clé du KNOWLEDGE-PACK (fixe, bakée au build via `PRAXIA_PACK_KEY`),
 * DISTINCTE de la clé COFFRE per-device (`PRAXIA_DB_KEY`, dossiers privés). Le
 * pack étant du droit PUBLIC, cette clé fixe ne sert que le chiffrement-au-repos /
 * anti-copie, pas la confidentialité. Elle permet au SERVEUR de bâtir l'index déjà
 * chiffré (même clé côté client) → plus de rekey in-place. `null` si absente ;
 * throw `LegalPackKeyError` si présente mais mal formée.
 */
export function resolveKnowledgePackKeyHex(explicit?: string): string | null {
  const keyHex = (explicit ?? process.env.PRAXIA_PACK_KEY)?.trim();
  if (!keyHex) return null;
  if (keyHex.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    throw new LegalPackKeyError("PRAXIA_PACK_KEY must be 64 hex characters (a 32-byte key)");
  }
  return keyHex;
}

/** True si le fichier commence par le magic SQLite plaintext (16 octets). */
export function isPlaintextSqlite(path: string): boolean {
  const fd = openSync(path, "r");
  try {
    const header = Buffer.alloc(16);
    readSync(fd, header, 0, 16, 0);
    return header.toString("latin1").startsWith("SQLite format 3");
  } finally {
    closeSync(fd);
  }
}

/**
 * Ouvre un `search.sqlite` chiffré du pack. Pose la séquence PRAGMA exacte et
 * force la lecture du header (fail-fast clé fausse).
 *
 * FAIL-SAFE : retourne `null` (jamais throw) si la clé est absente/invalide, si le
 * fichier est absent, ou si l'ouverture chiffrée échoue (clé fausse / non-SQLCipher).
 * Le caller RAG dégrade alors en [].
 *
 * Options (toutes optionnelles) :
 *   - readonly (def true)
 *   - keyHex (sinon process.env.PRAXIA_DB_KEY)
 *   - loadVecExtension (def false) — charge l'extension vectorielle sqlite-vec
 *   - vecExtensionPath (sinon process.env.PRAXIA_SQLITE_VEC_PATH)
 */
export function openLegalPackDb(
  path: string,
  options?: {
    readonly?: boolean;
    keyHex?: string;
    loadVecExtension?: boolean;
    vecExtensionPath?: string;
  },
): Database | null {
  if (!existsSync(path)) return null;

  // Clé du PACK d'abord (fixe, serveur-chiffré), puis repli sur la clé COFFRE
  // per-device pour un pack legacy encore chiffré à l'ancienne (le temps qu'une
  // MAJ re-télécharge le pack serveur-chiffré). `options.keyHex` force une clé.
  let keyHex: string | null;
  try {
    keyHex = options?.keyHex ?? resolveKnowledgePackKeyHex() ?? resolveLegalPackKeyHex();
  } catch {
    // Clé présente mais mal formée : pack non interrogeable → fail-safe null.
    return null;
  }
  if (keyHex === null) return null;

  const openWith = (hex: string): Database | null => {
    const candidate = new Database(path, { readonly: options?.readonly ?? true });
    try {
      // ORDRE CAP — cipher AVANT key (cf. encrypted-db.ts:49-50).
      candidate.pragma("cipher='sqlcipher'");
      candidate.pragma(`hexkey='${hex}'`);
      // Lecture concrète du header : la clé fausse échoue ici, pas au 1er SELECT.
      candidate.pragma("user_version");
      return candidate;
    } catch {
      candidate.close();
      return null;
    }
  };

  let db = openWith(keyHex);
  if (db === null) {
    // La clé pack n'ouvre pas (pack legacy chiffré clé-coffre) : on tente la clé
    // coffre en repli. Silencieux (jamais throw) : échec des deux → null fail-safe.
    let legacy: string | null = null;
    try {
      legacy = resolveLegalPackKeyHex();
    } catch {
      legacy = null;
    }
    if (legacy !== null && legacy !== keyHex) db = openWith(legacy);
  }
  if (db === null) return null;

  // Extension vectorielle (optionnelle) : APRÈS les PRAGMA clé. Un échec de load
  // NE throw PAS — on retourne la DB sans extension (B-client gère le fallback).
  if (options?.loadVecExtension) {
    try {
      const vecPath = options.vecExtensionPath ?? process.env.PRAXIA_SQLITE_VEC_PATH;
      if (vecPath) {
        db.loadExtension(vecPath);
      } else {
        // sqlite-vec expose le chemin du binaire bundlé via getLoadablePath().
        db.loadExtension(requireSqliteVec().getLoadablePath());
      }
    } catch (error) {
      console.error(`[legal-pack-db] sqlite-vec load failed (continuing without vec):`, error);
    }
  }

  return db;
}

/**
 * Ré-encode EN PLACE un `search.sqlite` plaintext en chiffré (clé du coffre).
 * Méthode : rekey in-place via `PRAGMA hexrekey` (Décision transverse §2 ; spiké).
 * `sqlcipher_export` n'existe PAS dans multiple-ciphers → écarté.
 *
 * - Fichier absent → no-op.
 * - Déjà chiffré et lisible avec `keyHex` → no-op idempotent.
 * - Chiffré mais illisible avec `keyHex` (clé fausse / corruption) → throw
 *   LegalPackKeyError. On ne wipe JAMAIS un fichier chiffré valide.
 * - Plaintext → ouvrir sans clé, `PRAGMA cipher='sqlcipher'` puis
 *   `PRAGMA hexrekey='<hex64>'` (chiffre la base existante EN PLACE, préserve
 *   FTS5 — rekey opère au niveau pages), close.
 *
 * Fallback documenté (NON activé) si `hexrekey` échouait : ATTACH d'une cible
 * plaintext + recreate du schéma/tables, puis swap atomique (aussi spiké).
 */
export function encryptLegalPackDbInPlace(path: string, keyHex: string): void {
  if (!existsSync(path)) return;

  if (!isPlaintextSqlite(path)) {
    // Déjà chiffré : vérifier qu'il s'ouvre avec NOTRE clé (sinon throw, pas de wipe).
    const check = openLegalPackDb(path, { readonly: true, keyHex });
    if (check === null) {
      throw new LegalPackKeyError(
        `legal pack at ${path} is encrypted but not readable with the provided key (refusing to wipe)`,
      );
    }
    check.close();
    return;
  }

  // Plaintext → rekey in-place. Ouvrir en écriture (pas readonly), sans clé.
  const db = new Database(path, { readonly: false });
  try {
    db.pragma("user_version"); // confirme que c'est bien lisible en plaintext
    // ORDRE CAP — cipher AVANT rekey. hexrekey chiffre la base existante en place.
    db.pragma("cipher='sqlcipher'");
    db.pragma(`hexrekey='${keyHex}'`);
  } catch (err) {
    db.close();
    throw new LegalPackKeyError(`failed to encrypt legal pack at ${path}`, err);
  }
  db.close();

  // Vérification post-rekey : la DB doit s'ouvrir chiffrée avec la clé (fail-fast).
  const verify = openLegalPackDb(path, { readonly: true, keyHex });
  if (verify === null) {
    throw new LegalPackKeyError(`post-rekey verification failed for ${path}`);
  }
  verify.close();
}

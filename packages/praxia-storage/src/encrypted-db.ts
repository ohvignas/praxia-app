// Wrapper SQLCipher autour de better-sqlite3-multiple-ciphers.
//
// Fail-secure : si la clé est fausse, la 1re requête lance une exception
// "file is not a database" ou "file is encrypted or is not a database".
// Le wrapper convertit ces erreurs en `PraxiaEncryptionError` typée.
import Database from "better-sqlite3-multiple-ciphers";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { existsSync } from "node:fs";

import { formatKeyForPragma } from "./key-derivation.js";

export interface EncryptedDbOptions {
  /** Chemin du fichier SQLite. */
  path: string;
  /** Clé de chiffrement 32 octets (sortie de deriveKey()). */
  key: Buffer | Uint8Array;
  /** Si `true`, ouvre en read-only. */
  readonly?: boolean;
  /** Mode SQLCipher : "sqlcipher" (compat SQLCipher 4) ou "rc4" (legacy). */
  cipher?: "sqlcipher" | "rc4";
}

/** Erreur typée — séparée des erreurs SQL génériques pour faciliter le fail-secure. */
export class PraxiaEncryptionError extends Error {
  public override readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(`[praxia-storage] ${message}`);
    this.name = "PraxiaEncryptionError";
    if (cause !== undefined) this.cause = cause;
  }
}

/**
 * Ouvre une DB SQLite chiffrée. Toute écriture/lecture passe par AES-256-CBC
 * via SQLCipher (couche transparente, pas d'API spéciale côté SQL).
 *
 * Refuse de retourner une instance si la clé est mauvaise — pas de fallback
 * non chiffré.
 */
export function openEncryptedDb(options: EncryptedDbOptions): DatabaseType {
  const db = new Database(options.path, {
    readonly: options.readonly ?? false,
  });

  try {
    // Configurer SQLCipher : cipher + key. L'ordre compte (cipher AVANT key).
    const cipher = options.cipher ?? "sqlcipher";
    db.pragma(`cipher='${cipher}'`);
    db.pragma(`hexkey='${formatKeyForPragma(options.key)}'`);

    // Force une lecture concrète du header — c'est ici que SQLCipher décide
    // si la clé est correcte. Sans ça, l'erreur n'apparaît qu'au 1er SQL.
    db.pragma("user_version");
  } catch (err) {
    db.close();
    throw new PraxiaEncryptionError(
      `failed to open encrypted DB at ${options.path}: wrong key or non-SQLCipher file`,
      err,
    );
  }

  return db;
}

/**
 * Initialise une NOUVELLE DB chiffrée (vide, juste avec la clé posée).
 * Utile pour le 1er setup d'un poste.
 *
 * Si le fichier existe déjà, lève une erreur — on ne veut pas écraser
 * accidentellement.
 */
export function createEncryptedDb(options: EncryptedDbOptions): DatabaseType {
  if (existsSync(options.path)) {
    throw new PraxiaEncryptionError(`cannot create — file already exists at ${options.path}`);
  }
  // L'ouverture en mode write crée le fichier
  const db = new Database(options.path, { readonly: false });
  try {
    const cipher = options.cipher ?? "sqlcipher";
    db.pragma(`cipher='${cipher}'`);
    db.pragma(`hexkey='${formatKeyForPragma(options.key)}'`);
    // Forcer l'écriture du header chiffré en faisant une 1re modif
    db.exec(`CREATE TABLE IF NOT EXISTS _praxia_init (created_at TEXT NOT NULL)`);
    db.exec(`INSERT INTO _praxia_init (created_at) VALUES ('${new Date().toISOString()}')`);
  } catch (err) {
    db.close();
    throw new PraxiaEncryptionError(`failed to initialize encrypted DB at ${options.path}`, err);
  }
  return db;
}

/**
 * Rotation de clé : ré-encrypte une DB avec une nouvelle clé via `PRAGMA rekey`.
 * La DB doit être ouverte avec l'ancienne clé.
 */
export function rekey(db: DatabaseType, newKey: Buffer | Uint8Array): void {
  try {
    db.pragma(`hexrekey='${formatKeyForPragma(newKey)}'`);
  } catch (err) {
    throw new PraxiaEncryptionError("rekey failed", err);
  }
}

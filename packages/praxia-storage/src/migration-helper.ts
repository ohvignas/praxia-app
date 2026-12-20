// Migration d'une DB SQLite plain vers une DB chiffrée SQLCipher.
//
// sqlite3mc (le moteur derrière better-sqlite3-multiple-ciphers) n'expose pas
// la fonction `sqlcipher_export()` du SQLCipher officiel. On fait à la place
// une copie table-par-table : schéma + données + indexes + triggers.
//
// Garanties :
//   - source reste intacte (lecture seule)
//   - target créé from scratch et chiffré dès la 1re écriture
//   - jette si target existe déjà (pas d'écrasement silencieux)
//   - copie en TRANSACTION → tout ou rien
import Database from "better-sqlite3-multiple-ciphers";
import { existsSync, rmSync } from "node:fs";

import { PraxiaEncryptionError, createEncryptedDb } from "./encrypted-db.js";

export interface MigrationOptions {
  /** DB existante non chiffrée. */
  sourcePath: string;
  /** Chemin où écrire la DB chiffrée (NE DOIT PAS exister). */
  targetPath: string;
  /** Clé 32 octets pour la DB cible. */
  key: Buffer | Uint8Array;
}

interface SqliteMasterRow {
  type: string;
  name: string;
  sql: string | null;
}

const INTERNAL_TABLE_PREFIXES = ["sqlite_", "_praxia_init"];

function isInternalTable(name: string): boolean {
  return INTERNAL_TABLE_PREFIXES.some((p) => name.startsWith(p));
}

export function migratePlainToEncrypted(options: MigrationOptions): void {
  if (!existsSync(options.sourcePath)) {
    throw new PraxiaEncryptionError(`source DB not found: ${options.sourcePath}`);
  }

  if (existsSync(options.targetPath)) {
    throw new PraxiaEncryptionError(
      `target already exists, refusing to overwrite: ${options.targetPath}`,
    );
  }

  // Ouvre la source en read-only
  const source = new Database(options.sourcePath, { readonly: true });
  // Crée la cible chiffrée (avec _praxia_init dedans)
  const target = createEncryptedDb({ path: options.targetPath, key: options.key });

  try {
    target.exec("BEGIN IMMEDIATE TRANSACTION");

    // 1. Lire le DDL de toutes les tables + indexes + triggers
    const objects = source
      .prepare<
        [],
        SqliteMasterRow
      >("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rootpage")
      .all();

    // 2. Recréer le schéma dans la cible (sauf objets internes)
    for (const obj of objects) {
      if (isInternalTable(obj.name)) continue;
      if (obj.sql) target.exec(obj.sql);
    }

    // 3. Copier les données de chaque table
    const tables = objects.filter((o) => o.type === "table" && !isInternalTable(o.name));
    for (const t of tables) {
      const rows = source.prepare(`SELECT * FROM "${t.name}"`).all() as Record<string, unknown>[];
      if (rows.length === 0) continue;

      const firstRow = rows[0];
      if (!firstRow) continue;
      const columns = Object.keys(firstRow);
      const placeholders = columns.map(() => "?").join(",");
      const quotedColumns = columns.map((c) => `"${c}"`).join(",");
      const insert = target.prepare(
        `INSERT INTO "${t.name}" (${quotedColumns}) VALUES (${placeholders})`,
      );
      for (const row of rows) {
        insert.run(...columns.map((c) => row[c]));
      }
    }

    target.exec("COMMIT");
  } catch (err) {
    try {
      target.exec("ROLLBACK");
    } catch {
      // ignore rollback errors
    }
    target.close();
    source.close();
    // Détruire le fichier cible partiellement écrit

    if (existsSync(options.targetPath)) {
      rmSync(options.targetPath);
    }
    throw new PraxiaEncryptionError(
      `migration from ${options.sourcePath} to ${options.targetPath} failed`,
      err,
    );
  }

  source.close();
  target.close();
}

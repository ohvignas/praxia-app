// Encrypted-at-rest opener for the per-case derived search indexes
// (chunk-vectors.sqlite, case-chunks.sqlite). These indexes hold the FULL TEXT of
// confidential client documents, so they must be encrypted with the same key
// chain as praxia.db (SQLCipher via better-sqlite3-multiple-ciphers) — otherwise a
// stolen disk / backup leaks every ingested document in cleartext.
//
// The key is the backend's PRAXIA_DB_KEY (hex), the same secret that already keys
// praxia.db (see context/production-context.ts). The indexes are DERIVED data —
// rebuildable from praxia.db + re-ingestion — so a legacy PLAINTEXT index that
// cannot be opened with the key is dropped and recreated encrypted, rather than
// crashing the backend on upgrade.
import { closeSync, existsSync, openSync, readSync, renameSync, rmSync } from "node:fs";

import { PraxiaEncryptionError, openEncryptedDb } from "@praxia/storage";
import Database from "better-sqlite3-multiple-ciphers";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

/** Resolve the 32-byte SQLCipher key from PRAXIA_DB_KEY (or an explicit override for tests). */
export function resolveIndexEncryptionKey(explicitKey?: Buffer): Buffer {
  if (explicitKey) return explicitKey;
  const keyHex = process.env.PRAXIA_DB_KEY?.trim();
  if (!keyHex) {
    throw new Error(
      "PRAXIA_DB_KEY is required to open the encrypted case search indexes. " +
        "Set it via the desktop app (Touch ID) or dev-local.",
    );
  }
  if (keyHex.length !== 64) {
    throw new Error("PRAXIA_DB_KEY must be 64 hex characters (a 32-byte key).");
  }
  return Buffer.from(keyHex, "hex");
}

/** True if the file at `path` begins with the unencrypted SQLite magic header. */
function isPlaintextSqlite(path: string): boolean {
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
 * Copies all rows from `table` in `src` (plaintext) into `dst` (encrypted).
 * Uses SELECT * so it works with any column set — BLOB columns are preserved
 * byte-identical via better-sqlite3's Buffer pass-through.
 */
function copyTable(src: DatabaseType, dst: DatabaseType, table: string): void {
  const exists = src.prepare(`SELECT name FROM sqlite_master WHERE name = ?`).get(table);
  if (!exists) return;
  const rows = src.prepare(`SELECT * FROM "${table}"`).all() as Array<Record<string, unknown>>;
  if (rows.length === 0) return;
  const firstRow = rows[0]!;
  const columns = Object.keys(firstRow);
  const insert = dst.prepare(
    `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
  );
  const insertAll = dst.transaction((all: Array<Record<string, unknown>>) => {
    for (const row of all) insert.run(...columns.map((c) => row[c]));
  });
  insertAll(rows);
}

/**
 * Purge WAL/SHM/journal sidecars for `path` (stale after a rename).
 */
function purgeSidecars(path: string): void {
  for (const sidecar of [`${path}-wal`, `${path}-shm`, `${path}-journal`]) {
    rmSync(sidecar, { force: true });
  }
}

/**
 * Open (or create) an encrypted per-case index DB at `path`. If an existing file
 * is legacy plaintext (can't decrypt with the key), it is removed and recreated
 * encrypted — safe because these indexes are regenerable.
 */
export function openEncryptedIndexDb(path: string, explicitKey?: Buffer): DatabaseType {
  const key = resolveIndexEncryptionKey(explicitKey);
  if (existsSync(path)) {
    try {
      return openEncryptedDb({ path, key });
    } catch (error) {
      // Only migrate a LEGACY PLAINTEXT sqlite (regenerable, safe to drop). If the
      // file is NOT a plaintext sqlite, it is an encrypted index that failed to open
      // (wrong key / corruption) — do NOT delete it (never silently wipe valid
      // encrypted data, e.g. on key rotation); fail loud instead.
      if (!isPlaintextSqlite(path)) {
        throw error;
      }
      for (const sidecar of [path, `${path}-wal`, `${path}-shm`, `${path}-journal`]) {
        rmSync(sidecar, { force: true });
      }
    }
  }
  return openEncryptedDb({ path, key });
}

/**
 * Open encrypted; if the existing file is legacy plaintext, migrate it LOSSLESSLY:
 * create a new encrypted file with `schemaSql`, copy the tables listed in
 * `tablesToCopy` row-by-row, swap atomically. No data loss.
 */
export function openEncryptedIndexDbWithMigration(options: {
  path: string;
  schemaSql: string;
  tablesToCopy: readonly string[];
  explicitKey?: Buffer;
}): DatabaseType {
  const { path, schemaSql, tablesToCopy, explicitKey } = options;
  const key = resolveIndexEncryptionKey(explicitKey);

  // Happy path: open encrypted directly (new file or already encrypted).
  if (!existsSync(path) || !isPlaintextSqlite(path)) {
    return openEncryptedDb({ path, key });
  }

  // Legacy plaintext detected — lossless migration.
  let plain: DatabaseType;
  try {
    plain = new Database(path, { readonly: true });
    plain.pragma("user_version"); // throws if somehow encrypted (wrong key scenario)
  } catch {
    // If we can't open it as plaintext either, something is very wrong — let
    // openEncryptedDb handle it (will throw PraxiaEncryptionError).
    throw new PraxiaEncryptionError(
      `Cannot open ${path} as plaintext for migration — file may be corrupted`,
    );
  }

  const tmpPath = `${path}.enc-migrating`;
  try {
    rmSync(tmpPath, { force: true });
    const enc = openEncryptedDb({ path: tmpPath, key });
    try {
      enc.exec(schemaSql);
      for (const table of tablesToCopy) {
        copyTable(plain, enc, table);
      }
    } finally {
      enc.close();
    }
    // Purge stale WAL/SHM of the plaintext file before atomic swap.
    purgeSidecars(path);
    renameSync(tmpPath, path);
  } finally {
    plain.close();
  }

  return openEncryptedDb({ path, key });
}

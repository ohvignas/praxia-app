import { existsSync, unlinkSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export interface ExportEncryptedDbOptions {
  db: DatabaseType;
  destPath: string;
}

function isCipherIncompatibleBackup(err: unknown): boolean {
  return err instanceof Error && err.message.includes("incompatible source and target databases");
}

function vacuumInto(db: DatabaseType, destPath: string): void {
  if (existsSync(destPath)) unlinkSync(destPath);
  db.exec(`VACUUM INTO '${destPath.replace(/'/g, "''")}'`);
}

/**
 * Consistent copy of a live SQLCipher vault. Tries `db.backup(destPath)` first
 * (better-sqlite3). sqlite3mc rejects cipher-vs-plain backups, so we fall back
 * to `VACUUM INTO`, which keeps the same page-level key. Never a plaintext dump.
 */
export async function exportEncryptedDb(options: ExportEncryptedDbOptions): Promise<void> {
  const { db, destPath } = options;
  await mkdir(dirname(destPath), { recursive: true });
  try {
    await db.backup(destPath);
  } catch (err) {
    if (!isCipherIncompatibleBackup(err)) throw err;
    vacuumInto(db, destPath);
  }
}

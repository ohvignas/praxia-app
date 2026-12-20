import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

import {
  praxiaError,
  requireHostIdentity,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import { openPraxiaDb } from "../../../../persistence/db.js";
import { exportEncryptedDb } from "./export.js";

export const BACKUP_EXPORT_FILENAME = "praxia-backup.db";
export const BACKUP_EXPORT_CONTENT_TYPE = "application/octet-stream";

export interface BackupExportOptions {
  db?: DatabaseType;
}

export interface BackupExportBytes {
  ok: true;
  status: 200;
  bytes: Buffer;
  filename: typeof BACKUP_EXPORT_FILENAME;
  contentType: typeof BACKUP_EXPORT_CONTENT_TYPE;
}

function openLiveVault(env: NodeJS.ProcessEnv = process.env): DatabaseType | null {
  const dataDir = env.PRAXIA_DATA_DIR?.trim();
  const keyHex = env.PRAXIA_DB_KEY?.trim();
  if (!dataDir || !keyHex) return null;
  return openPraxiaDb({ path: join(dataDir, "praxia.db"), key: Buffer.from(keyHex, "hex") });
}

export async function handleExportBackup(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: BackupExportOptions = {},
): Promise<PraxiaOutcome<never> | BackupExportBytes> {
  // Copie complète du coffre : poste hôte uniquement (jamais un poste Link).
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;

  const owned = options.db === undefined;
  let db: DatabaseType | null = options.db ?? null;
  if (!db) {
    try {
      db = openLiveVault();
    } catch {
      return praxiaError(503, "api_error", "encrypted database is not mounted");
    }
  }
  if (!db) {
    return praxiaError(503, "api_error", "encrypted database is not mounted");
  }

  const destPath = join(tmpdir(), `praxia-backup-${randomUUID()}.db`);
  try {
    await exportEncryptedDb({ db, destPath });
    const bytes = await readFile(destPath);
    return {
      ok: true,
      status: 200,
      bytes,
      filename: BACKUP_EXPORT_FILENAME,
      contentType: BACKUP_EXPORT_CONTENT_TYPE,
    };
  } catch {
    return praxiaError(500, "api_error", "backup export failed");
  } finally {
    await rm(destPath, { force: true });
    if (owned) db.close();
  }
}

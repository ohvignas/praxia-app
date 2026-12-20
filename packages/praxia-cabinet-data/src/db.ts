import { join } from "node:path";
import { openEncryptedDb } from "@praxia/storage";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

function resolveCabinetDbEnv(): { path: string; key: Buffer } {
  const keyHex = process.env.PRAXIA_DB_KEY?.trim();
  const dataDir = process.env.PRAXIA_DATA_DIR;
  if (!keyHex || !/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    throw new Error("PRAXIA_DB_KEY manquante ou invalide.");
  }
  if (!dataDir) throw new Error("PRAXIA_DATA_DIR manquante.");
  return { path: join(dataDir, "praxia.db"), key: Buffer.from(keyHex, "hex") };
}

/** Ouvre praxia.db en lecture seule via PRAXIA_DB_KEY + PRAXIA_DATA_DIR. */
export function openCabinetDbFromEnv(): DatabaseType {
  const { path, key } = resolveCabinetDbEnv();
  return openEncryptedDb({ path, key, readonly: true });
}

/** Ouvre praxia.db en écriture (tools MCP internes gated). */
export function openCabinetDbWritableFromEnv(): DatabaseType {
  const { path, key } = resolveCabinetDbEnv();
  return openEncryptedDb({ path, key, readonly: false });
}

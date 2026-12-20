import { anonymizeCabinetPayload } from "./anonymize-egress.js";
import { cabinetMcpAnonymizeEgress } from "./server-context.js";
import {
  openCabinetDbFromEnv,
  openCabinetDbWritableFromEnv,
} from "@praxia/cabinet-data";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export const DEFAULT_CABINET_ID = process.env.PRAXIA_CABINET_ID?.trim() || "cab-1";

export function dataDirFromEnv(): string {
  const dataDir = process.env.PRAXIA_DATA_DIR;
  if (!dataDir) throw new Error("PRAXIA_DATA_DIR manquante.");
  return dataDir;
}

export function jsonResult(data: unknown) {
  const payload = cabinetMcpAnonymizeEgress() ? anonymizeCabinetPayload(data) : data;
  return { content: [{ type: "text" as const, text: JSON.stringify(payload) }] };
}

export function withReadDb<T>(fn: (db: DatabaseType, cabinetId: string, dataDir: string) => T): T {
  const db = openCabinetDbFromEnv();
  try {
    return fn(db, DEFAULT_CABINET_ID, dataDirFromEnv());
  } finally {
    db.close();
  }
}

export function withWriteDb<T>(fn: (db: DatabaseType, cabinetId: string) => T): T {
  const db = openCabinetDbWritableFromEnv();
  try {
    return fn(db, DEFAULT_CABINET_ID);
  } finally {
    db.close();
  }
}

export function writeToolsEnabled(): boolean {
  return process.env.PRAXIA_MCP_CABINET_WRITE === "1";
}

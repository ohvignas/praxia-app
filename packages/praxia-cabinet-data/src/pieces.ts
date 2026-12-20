import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { getAffaire } from "./affaires.js";
import { decryptIfNeeded } from "./file-at-rest.js";

export interface AffairePieceMeta {
  id: string;
  originalName: string;
  status: string;
  sizeBytes: number;
  indexedAt: string | null;
}

export function listAffairePieces(
  db: DatabaseType,
  args: { dataDir: string; cabinetId: string; affaireId: string },
): AffairePieceMeta[] {
  if (!getAffaire(db, { cabinetId: args.cabinetId, affaireId: args.affaireId })) return [];
  const manifestPath = join(args.dataDir, "case-documents", args.affaireId, "manifest.json");
  if (!existsSync(manifestPath)) return [];
  const parsed = JSON.parse(decryptIfNeeded(readFileSync(manifestPath)).toString("utf8")) as {
    documents?: unknown[];
  };
  if (!Array.isArray(parsed.documents)) return [];
  const out: AffairePieceMeta[] = [];
  for (const entry of parsed.documents) {
    if (!entry || typeof entry !== "object") continue;
    const doc = entry as Record<string, unknown>;
    if (typeof doc.id !== "string" || typeof doc.originalName !== "string") continue;
    out.push({
      id: doc.id,
      originalName: doc.originalName,
      status: typeof doc.status === "string" ? doc.status : "unknown",
      sizeBytes: typeof doc.sizeBytes === "number" ? doc.sizeBytes : 0,
      indexedAt: typeof doc.indexedAt === "string" ? doc.indexedAt : null,
    });
  }
  return out;
}

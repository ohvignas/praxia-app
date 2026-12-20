import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createLegalSearchSqlite, isPlaintextSqlite } from "@praxia/legal-knowledge";
import { describe, expect, it } from "vitest";

import { migrateLegalPackEncryption } from "../electron/legal-pack-migrate.js";

const KEY = "f".repeat(64);
const GB = 1024 ** 3;

function plaintextIndexAt(dbPath: string): void {
  const w = createLegalSearchSqlite(dbPath); // pas de clé → plaintext
  w.insert({
    id: "1",
    documentId: "d1",
    title: "t",
    sourceId: "s",
    sourceKind: "statute",
    jurisdictionId: "FR",
    citation: "c",
    url: "u",
    language: "fr",
    effectiveDate: null,
    updatedAt: "2026-01-01",
    codeTitle: null,
    articleNumber: null,
    decisionNumber: null,
    text: "hypotheque",
  } as never);
  w.finish();
}

function makeActivePack(): { dataRoot: string; indexPath: string } {
  const dataRoot = mkdtempSync(join(tmpdir(), "praxia-sweep-"));
  const activeDir = join(dataRoot, "legal-knowledge", "active", "FR");
  mkdirSync(activeDir, { recursive: true });
  const indexPath = join(activeDir, "search.sqlite");
  plaintextIndexAt(indexPath);
  return { dataRoot, indexPath };
}

describe("migrateLegalPackEncryption disk guard", () => {
  it("chiffre l'index plaintext quand il y a la place", async () => {
    const { dataRoot, indexPath } = makeActivePack();
    const res = await migrateLegalPackEncryption({
      dataRoot,
      keyHex: KEY,
      freeDiskBytes: async () => 50 * GB,
    });
    expect(res.migrated).toContain(indexPath);
    expect(existsSync(indexPath)).toBe(true);
    expect(isPlaintextSqlite(indexPath)).toBe(false); // désormais chiffré
  });

  it("SUPPRIME l'index plaintext (jamais de rekey) quand le disque ne peut pas tenir le journal", async () => {
    const { dataRoot, indexPath } = makeActivePack();
    const res = await migrateLegalPackEncryption({
      dataRoot,
      keyHex: KEY,
      freeDiskBytes: async () => 1 * GB, // < dbBytes + plancher 8 Go → pas la place
    });
    expect(res.migrated).not.toContain(indexPath);
    expect(res.skipped).toContain(indexPath);
    expect(existsSync(indexPath)).toBe(false); // supprimé → fallback streaming, jamais saturé
  });
});

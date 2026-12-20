import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createLegalSearchSqlite } from "@praxia/legal-knowledge";
import { describe, expect, it } from "vitest";

import { __test__encryptActivePackIndexes as encryptActive } from "../electron/legal-pack-manager.js";

const KEY = "d".repeat(64);

function encryptedIndexAt(dbPath: string): void {
  const w = createLegalSearchSqlite(dbPath, { hexKey: KEY });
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
    text: "bail",
  } as never);
  w.finish();
}

describe("encrypted pack index is not rekeyed on activate", () => {
  it("leaves a server-encrypted search.sqlite byte-identical (no-op)", async () => {
    const root = mkdtempSync(join(tmpdir(), "praxia-actenc-"));
    const activeDir = join(root, "FR");
    mkdirSync(activeDir, { recursive: true });
    writeFileSync(join(activeDir, "manifest.json"), JSON.stringify({ additionalTiers: [] }));
    const dbPath = join(activeDir, "search.sqlite");
    encryptedIndexAt(dbPath);

    const before = readFileSync(dbPath);
    // encryptActivePackIndexes avec LA clé du pack : l'index est déjà chiffré avec
    // cette clé → encryptLegalPackDbInPlace ouvre, vérifie, no-op (jamais de rekey).
    await encryptActive(activeDir, KEY);
    const after = readFileSync(dbPath);

    expect(after.equals(before)).toBe(true);
  });
});

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import {
  ensureLegalLibraryStatsSidecar,
  readLegalLibraryStats,
  LIBRARY_STATS_SIDECAR,
} from "../src/library-stats.js";

// Le pack est désormais chiffré au repos (clé du coffre) : les fixtures
// `search.sqlite` doivent être chiffrées et la clé posée dans l'env, sinon
// `countInto` (best-effort) renvoie sans compter.
const KEY_HEX = "e".repeat(64);

/** Écrit un search.sqlite minimal CHIFFRÉ (même schéma FTS5 que le vrai index). */
function writeChunkIndex(path: string, rows: Array<[id: string, documentId: string, sourceKind: string]>) {
  const db = new Database(path);
  db.pragma("cipher='sqlcipher'");
  db.pragma(`hexkey='${KEY_HEX}'`);
  db.exec(`CREATE VIRTUAL TABLE legal_chunks_fts USING fts5(
    id UNINDEXED, documentId UNINDEXED, title, sourceId UNINDEXED,
    sourceKind UNINDEXED, jurisdictionId UNINDEXED, citation, url UNINDEXED,
    codeTitle UNINDEXED, effectiveDate UNINDEXED, articleNumber UNINDEXED,
    decisionNumber UNINDEXED, text, tokenize = 'unicode61 remove_diacritics 2')`);
  const ins = db.prepare(
    `INSERT INTO legal_chunks_fts (id, documentId, title, sourceId, sourceKind, jurisdictionId, citation, url, codeTitle, effectiveDate, articleNumber, decisionNumber, text)
     VALUES (?, ?, 't', 's', ?, 'FR', 'c', 'u', '', '', '', '', 'corps')`,
  );
  for (const [id, documentId, sourceKind] of rows) ins.run(id, documentId, sourceKind);
  db.close();
}

let dir: string;
beforeEach(() => {
  process.env.PRAXIA_DB_KEY = KEY_HEX;
  dir = mkdtempSync(join(tmpdir(), "praxia-stats-"));
  // search.sqlite minimal CHIFFRÉ : même schéma FTS5 que le vrai index.
  const db = new Database(join(dir, "search.sqlite"));
  db.pragma("cipher='sqlcipher'");
  db.pragma(`hexkey='${KEY_HEX}'`);
  db.exec(`CREATE VIRTUAL TABLE legal_chunks_fts USING fts5(
    id UNINDEXED, documentId UNINDEXED, title, sourceId UNINDEXED,
    sourceKind UNINDEXED, jurisdictionId UNINDEXED, citation, url UNINDEXED,
    codeTitle UNINDEXED, effectiveDate UNINDEXED, articleNumber UNINDEXED,
    decisionNumber UNINDEXED, text, tokenize = 'unicode61 remove_diacritics 2')`);
  const ins = db.prepare(
    `INSERT INTO legal_chunks_fts (id, documentId, title, sourceId, sourceKind, jurisdictionId, citation, url, codeTitle, effectiveDate, articleNumber, decisionNumber, text)
     VALUES (?, ?, 't', 's', ?, 'FR', 'c', 'u', '', '', '', '', 'corps')`,
  );
  // doc-1 a DEUX chunks (dédupliqué par documentId), doc-2 statute, doc-3 case_law.
  ins.run("c1", "doc-1", "statute");
  ins.run("c2", "doc-1", "statute");
  ins.run("c3", "doc-2", "statute");
  ins.run("c4", "doc-3", "case_law");
  db.close();
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ version: "2026.06.12" }));
});
afterEach(() => {
  delete process.env.PRAXIA_DB_KEY;
  rmSync(dir, { recursive: true, force: true });
});

describe("library-stats sidecar", () => {
  it("calcule les comptes de documents distincts par sourceKind et les persiste", async () => {
    await ensureLegalLibraryStatsSidecar(dir);
    expect(existsSync(join(dir, LIBRARY_STATS_SIDECAR))).toBe(true);
    const stats = await readLegalLibraryStats(dir);
    expect(stats).not.toBeNull();
    expect(stats?.documentsBySourceKind).toEqual({ statute: 2, case_law: 1 });
    expect(stats?.totalDocuments).toBe(3);
    expect(stats?.packVersion).toBe("2026.06.12");
  });

  it("est idempotent : un sidecar déjà à la bonne version n'est pas recalculé", async () => {
    await ensureLegalLibraryStatsSidecar(dir);
    const first = await readLegalLibraryStats(dir);
    await ensureLegalLibraryStatsSidecar(dir); // 2e appel = no-op
    const second = await readLegalLibraryStats(dir);
    expect(second?.computedAt).toBe(first?.computedAt);
  });

  it("readLegalLibraryStats → null si sidecar absent", async () => {
    expect(await readLegalLibraryStats(dir)).toBeNull();
  });

  it("inclut un palier additionnel (jurisprudence → case_law) dans les comptes", async () => {
    // Palier jurisprudence posé : <dir>/jurisprudence/search.sqlite + déclaré au manifest.
    mkdirSync(join(dir, "jurisprudence"));
    writeChunkIndex(join(dir, "jurisprudence", "search.sqlite"), [
      ["jc1", "arret-1", "case_law"],
      ["jc2", "arret-2", "case_law"],
    ]);
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({
        version: "2026.06.12",
        additionalTiers: [{ tier: "case_law", path: "jurisprudence" }],
      }),
    );
    await ensureLegalLibraryStatsSidecar(dir);
    const stats = await readLegalLibraryStats(dir);
    // Cœur (statute 2, case_law 1) + palier (case_law 2) → case_law 3.
    expect(stats?.documentsBySourceKind).toEqual({ statute: 2, case_law: 3 });
    expect(stats?.totalDocuments).toBe(5);
    expect(stats?.countedTiers).toEqual(["jurisprudence"]);
  });

  it("recalcule quand un palier apparaît APRÈS le 1er calcul (staleness path-based)", async () => {
    // 1) Le manifest déclare le palier mais son index n'est pas encore posé → Cœur seul.
    writeFileSync(
      join(dir, "manifest.json"),
      JSON.stringify({
        version: "2026.06.12",
        additionalTiers: [{ tier: "case_law", path: "jurisprudence" }],
      }),
    );
    await ensureLegalLibraryStatsSidecar(dir);
    const before = await readLegalLibraryStats(dir);
    expect(before?.countedTiers).toEqual([]); // palier pas encore présent sur disque

    // 2) La jurisprudence finit de s'installer (index posé) → le sidecar est périmé.
    mkdirSync(join(dir, "jurisprudence"));
    writeChunkIndex(join(dir, "jurisprudence", "search.sqlite"), [["jc1", "arret-1", "case_law"]]);
    await ensureLegalLibraryStatsSidecar(dir);
    const after = await readLegalLibraryStats(dir);
    expect(after?.countedTiers).toEqual(["jurisprudence"]);
    expect(after?.documentsBySourceKind.case_law).toBe(2); // 1 (cœur) + 1 (palier)
    expect(after?.computedAt).not.toBe(before?.computedAt);
  });
});

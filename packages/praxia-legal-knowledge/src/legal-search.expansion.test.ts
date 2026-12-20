/**
 * Integration test : expansion de requête dans le MATCH FTS.
 * Vérifie que searchLegalLibrary trouve un article indexé sous « résiliation »
 * (terme absent de la requête) quand on cherche « rupture » (synonyme expansé).
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createLegalSearchSqlite, type SearchIndexChunkRow } from "./search-sqlite.js";
import { searchLegalLibrary } from "./legal-search.js";
import { encryptLegalPackDbInPlace } from "./legal-pack-db.js";

const TEST_DB_KEY = "e".repeat(64);

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "expansion-"));
  process.env.PRAXIA_DB_KEY = TEST_DB_KEY;
});
afterEach(async () => {
  delete process.env.PRAXIA_DB_KEY;
  await rm(dir, { recursive: true, force: true });
});

function mkChunk(id: string, text: string): SearchIndexChunkRow {
  return {
    id,
    documentId: `doc-${id}`,
    title: `Titre ${id}`,
    sourceId: "test",
    sourceKind: "statute",
    jurisdictionId: "FR",
    citation: id,
    url: `https://example.test/${id}`,
    language: "fr",
    effectiveDate: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    codeTitle: null,
    articleNumber: null,
    decisionNumber: null,
    text,
  };
}

function buildIndex(rows: SearchIndexChunkRow[]): string {
  const path = join(dir, "search.sqlite");
  const writer = createLegalSearchSqlite(path);
  for (const row of rows) writer.insert(row);
  writer.finish();
  encryptLegalPackDbInPlace(path, TEST_DB_KEY);
  return path;
}

describe("searchLegalLibrary — expansion de requête", () => {
  it("trouve un article indexé sous « résiliation » via la requête « rupture »", async () => {
    // Ce chunk contient « résiliation » mais PAS « rupture ».
    // Sans expansion le MATCH rupture* ne matcherait rien.
    buildIndex([
      mkChunk("a", "La résiliation anticipée du contrat de bail."),
      mkChunk("b", "Disposition sans rapport avec la fin du contrat."),
    ]);

    const hits = await searchLegalLibrary({
      packDir: dir,
      query: "rupture",
      limit: 10,
    });

    // Avec expansion rupture→resiliation, le chunk "a" doit être remonté.
    const ids = hits.map((h) => h.id);
    expect(ids).toContain("a");
  });

  it("ne crashe PAS quand l'expansion produit un terme à tiret (vice → non-conformite)", async () => {
    // « vice » s'expanse vers « non-conformite » (avec tiret). Injecté brut dans le
    // MATCH FTS5 (`non-conformite*`), SQLite lit « conformite » comme une COLONNE et
    // jette « no such column: conformite » → toute la recherche crashait. Le chunk "a"
    // (qui contient « non-conformité ») doit être trouvé via ce terme expansé.
    buildIndex([
      mkChunk("a", "La non-conformité du bien vendu engage la garantie du vendeur."),
      mkChunk("b", "Disposition neutre sans rapport."),
    ]);

    const hits = await searchLegalLibrary({
      packDir: dir,
      query: "vice caché",
      limit: 10,
    });

    const ids = hits.map((h) => h.id);
    expect(ids).toContain("a");
  });

  it("les hits exacts restent en tête devant les hits expansés", async () => {
    // "a" : contient exactement « rupture » (top bm25)
    // "b" : contient « résiliation » (synonyme expansé, moins bon score bm25)
    buildIndex([
      mkChunk("a", "La rupture du contrat est effective immédiatement."),
      mkChunk("b", "La résiliation du bail avant terme est possible."),
    ]);

    const hits = await searchLegalLibrary({
      packDir: dir,
      query: "rupture",
      limit: 10,
    });

    expect(hits.length).toBeGreaterThanOrEqual(2);
    // "a" (hit exact rupture) doit apparaître avant "b" (hit expansé resiliation)
    const indexA = hits.findIndex((h) => h.id === "a");
    const indexB = hits.findIndex((h) => h.id === "b");
    expect(indexA).toBeGreaterThanOrEqual(0);
    expect(indexB).toBeGreaterThanOrEqual(0);
    expect(indexA).toBeLessThan(indexB);
  });
});

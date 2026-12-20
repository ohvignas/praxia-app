import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3-multiple-ciphers";
import { getLoadablePath } from "sqlite-vec";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { quantizeInt8ToBuffer } from "./int8-quantize.js";
import { searchLegalLibrary } from "./legal-search.js";
import { legalVectorSearch } from "./legal-vector-search.js";

const DIM = 1024;
// search.sqlite est CHIFFRÉ : searchLegalLibrary l'ouvre via openLegalPackDb, qui
// lit PRAXIA_DB_KEY (hex64). On pose la même clé pour le pack et l'env.
const TEST_KEY_HEX = Buffer.alloc(32, 9).toString("hex");

function l2(vec: number[]): number[] {
  let n = 0;
  for (const v of vec) n += v * v;
  n = Math.sqrt(n) || 1;
  return vec.map((v) => v / n);
}
function axisVector(axis: number): number[] {
  const v = new Array<number>(DIM).fill(0);
  v[axis] = 1;
  return l2(v);
}

let dir: string;
let savedKey: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "legal-dense-"));
  savedKey = process.env.PRAXIA_DB_KEY;
  process.env.PRAXIA_DB_KEY = TEST_KEY_HEX; // openLegalPackDb (FTS + dense) lit cette clé
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  if (savedKey === undefined) delete process.env.PRAXIA_DB_KEY;
  else process.env.PRAXIA_DB_KEY = savedKey;
});

/**
 * Mini pack chiffré : FTS5 external-content (legal_chunks + legal_chunks_fts) +
 * vec0. Le chunk-cible (L1237-11) NE contient PAS les tokens "rupture
 * conventionnelle" dans son corps → invisible en FTS-AND. Son vecteur est aligné
 * sur l'axe de la requête → remonté par le dense.
 */
function buildPack(packDir: string): void {
  const sqlitePath = join(packDir, "search.sqlite");
  const db = new Database(sqlitePath);
  db.pragma(`cipher='sqlcipher'`);
  db.pragma(`hexkey='${TEST_KEY_HEX}'`);
  db.pragma("user_version");
  db.loadExtension(getLoadablePath());
  db.exec(`CREATE TABLE legal_chunks (
    id TEXT, documentId TEXT, title TEXT, sourceId TEXT, sourceKind TEXT,
    jurisdictionId TEXT, citation TEXT, url TEXT, codeTitle TEXT, effectiveDate TEXT,
    articleNumber TEXT, decisionNumber TEXT, text TEXT
  );`);
  db.exec(`CREATE VIRTUAL TABLE legal_chunks_fts USING fts5(
    id, documentId, title, sourceId, sourceKind, jurisdictionId, citation, url,
    codeTitle, effectiveDate, articleNumber, decisionNumber, text,
    content='legal_chunks', content_rowid='rowid'
  );`);
  db.exec(`CREATE VIRTUAL TABLE legal_chunks_vec USING vec0(embedding int8[${DIM}]);`);

  const chunks = [
    {
      // cible : corps SANS les termes de la requête, mais c'est le bon article.
      id: "c-target",
      title: "Code du travail",
      sourceKind: "statute",
      citation: "L1237-11",
      url: "https://example.test/L1237-11",
      codeTitle: "Code du travail",
      articleNumber: "L1237-11",
      text: "Le contrat de travail peut prendre fin d'un commun accord entre les parties.",
      axis: 5,
    },
    {
      // bruit : contient littéralement "rupture" et "conventionnelle" mais hors-sujet.
      id: "c-noise",
      title: "Convention diverse",
      sourceKind: "convention",
      citation: "X-1",
      url: "https://example.test/x1",
      codeTitle: "Convention",
      articleNumber: "X-1",
      text: "rupture conventionnelle des relations commerciales entre societes.",
      axis: 99,
    },
  ];

  const insChunk = db.prepare(
    `INSERT INTO legal_chunks
      (id, documentId, title, sourceId, sourceKind, jurisdictionId, citation, url,
       codeTitle, effectiveDate, articleNumber, decisionNumber, text)
     VALUES (@id, @documentId, @title, @sourceId, @sourceKind, @jurisdictionId, @citation, @url,
       @codeTitle, @effectiveDate, @articleNumber, @decisionNumber, @text)`,
  );
  const insVec = db.prepare(`INSERT INTO legal_chunks_vec (rowid, embedding) VALUES (?, vec_int8(?))`);

  const tx = db.transaction(() => {
    for (const c of chunks) {
      insChunk.run({
        id: c.id,
        documentId: c.id,
        title: c.title,
        sourceId: c.id,
        sourceKind: c.sourceKind,
        jurisdictionId: "FR",
        citation: c.citation,
        url: c.url,
        codeTitle: c.codeTitle,
        effectiveDate: null,
        articleNumber: c.articleNumber,
        decisionNumber: null,
        text: c.text,
      });
      const rowid = db.prepare("SELECT last_insert_rowid() AS r").get() as { r: number };
      insVec.run(BigInt(rowid.r), quantizeInt8ToBuffer(axisVector(c.axis)));
    }
  });
  tx();
  // Reconstruire l'index FTS external-content depuis legal_chunks.
  db.exec(`INSERT INTO legal_chunks_fts(legal_chunks_fts) VALUES('rebuild');`);
  db.close();
}

describe("searchLegalLibrary — dense fusion", () => {
  it("la requête conceptuelle remonte L1237-11 (dense) que FTS-AND seul rate", async () => {
    const packDir = dir;
    buildPack(packDir);

    // Requête alignée sur l'axe 5 (= la cible). FTS-only ne contient "rupture
    // conventionnelle" QUE dans le chunk bruit.
    const queryVec = axisVector(5);
    const denseSearch = (args: { sqlitePath: string; query: string; k: number }) =>
      legalVectorSearch({
        sqlitePath: args.sqlitePath,
        query: args.query,
        k: args.k,
        deps: {
          embedQuery: () => Promise.resolve(queryVec),
          vecExtensionPath: getLoadablePath(),
          keyHex: TEST_KEY_HEX,
        },
      });

    const withDense = await searchLegalLibrary({
      packDir,
      query: "rupture conventionnelle",
      limit: 5,
      denseSearch,
    });
    const ftsOnly = await searchLegalLibrary({
      packDir,
      query: "rupture conventionnelle",
      limit: 5,
    });

    const denseIds = withDense.map((h) => h.citation);
    const ftsIds = ftsOnly.map((h) => h.citation);

    expect(denseIds).toContain("L1237-11"); // dense le fait remonter
    expect(ftsIds).not.toContain("L1237-11"); // FTS-AND seul le rate
    // ordre : la cible (autorité statute) passe devant le bruit (convention).
    expect(denseIds[0]).toBe("L1237-11");
  });

  it("denseSearch retourne [] (bge-m3 absent) → identique au FTS-only", async () => {
    const packDir = dir;
    buildPack(packDir);
    const degraded = await searchLegalLibrary({
      packDir,
      query: "rupture conventionnelle",
      limit: 5,
      denseSearch: () => Promise.resolve([]),
    });
    const ftsOnly = await searchLegalLibrary({
      packDir,
      query: "rupture conventionnelle",
      limit: 5,
    });
    expect(degraded.map((h) => h.citation)).toEqual(ftsOnly.map((h) => h.citation));
  });
});

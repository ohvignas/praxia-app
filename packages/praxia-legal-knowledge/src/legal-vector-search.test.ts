import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3-multiple-ciphers";
import { getLoadablePath } from "sqlite-vec";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { quantizeInt8ToBuffer } from "./int8-quantize.js";
import { legalVectorSearch } from "./legal-vector-search.js";

const DIM = 1024;
// Clé de coffre de test (32 octets → 64 hex). Le contrat canonique circule en hex.
const TEST_KEY_HEX = Buffer.alloc(32, 7).toString("hex");

function l2(vec: number[]): number[] {
  let n = 0;
  for (const v of vec) n += v * v;
  n = Math.sqrt(n) || 1;
  return vec.map((v) => v / n);
}

/** Vecteur 1024d concentré sur un axe (séparation nette pour un KNN déterministe). */
function axisVector(axis: number, sign = 1): number[] {
  const v = new Array<number>(DIM).fill(0);
  v[axis] = sign;
  return l2(v);
}

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "legal-vec-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * Construit un mini search.sqlite CHIFFRÉ avec un legal_chunks (4 lignes) + une
 * table vec0 legal_chunks_vec(rowid -> embedding int8[1024]).
 */
function buildEncryptedPack(sqlitePath: string): void {
  const db = new Database(sqlitePath);
  db.pragma(`cipher='sqlcipher'`);
  db.pragma(`hexkey='${TEST_KEY_HEX}'`);
  db.pragma("user_version");
  db.loadExtension(getLoadablePath());
  db.exec(`CREATE TABLE legal_chunks (
    rowid INTEGER PRIMARY KEY, id TEXT, title TEXT, sourceId TEXT, sourceKind TEXT,
    jurisdictionId TEXT, citation TEXT, url TEXT, codeTitle TEXT, effectiveDate TEXT,
    articleNumber TEXT, decisionNumber TEXT, documentId TEXT, text TEXT
  );`);
  db.exec(`CREATE VIRTUAL TABLE legal_chunks_vec USING vec0(embedding int8[${DIM}]);`);
  const insChunk = db.prepare(
    `INSERT INTO legal_chunks (rowid, id, citation, text) VALUES (?, ?, ?, ?)`,
  );
  const insVec = db.prepare(`INSERT INTO legal_chunks_vec (rowid, embedding) VALUES (?, vec_int8(?))`);
  const rows: Array<{ rowid: number; axis: number }> = [
    { rowid: 10, axis: 0 },
    { rowid: 20, axis: 1 },
    { rowid: 30, axis: 2 },
    { rowid: 40, axis: 3 },
  ];
  for (const r of rows) {
    insChunk.run(r.rowid, `chunk-${r.rowid}`, `L${r.rowid}-1`, `body ${r.rowid}`);
    // rowid bindé en BigInt sous multiple-ciphers (piège vérifié spec §2.3).
    // Quantize via le module PARTAGÉ → stored byte-identique à la requête (décision 5).
    insVec.run(BigInt(r.rowid), quantizeInt8ToBuffer(axisVector(r.axis)));
  }
  db.close();
}

describe("legalVectorSearch", () => {
  it("KNN remonte le rowid dont le vecteur est le plus proche de la requête", async () => {
    const sqlitePath = join(dir, "search.sqlite");
    buildEncryptedPack(sqlitePath);

    // Requête alignée sur l'axe 2 → doit remonter rowid 30 en tête.
    const embedQuery = () => Promise.resolve(axisVector(2));
    const hits = await legalVectorSearch({
      sqlitePath,
      query: "peu importe",
      k: 4,
      deps: { embedQuery, vecExtensionPath: getLoadablePath(), keyHex: TEST_KEY_HEX },
    });

    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.rowid).toBe(30);
    // distances croissantes
    for (let i = 1; i < hits.length; i++) {
      expect(hits[i]!.distance).toBeGreaterThanOrEqual(hits[i - 1]!.distance);
    }
    // rowid revient en `number` JS (et non BigInt) pour les appelants en aval.
    expect(typeof hits[0]!.rowid).toBe("number");
  });

  it("table vec0 absente → [] (dégradation, pas d'erreur)", async () => {
    const sqlitePath = join(dir, "novec.sqlite");
    const db = new Database(sqlitePath);
    db.pragma(`cipher='sqlcipher'`);
    db.pragma(`hexkey='${TEST_KEY_HEX}'`);
    db.exec(`CREATE TABLE legal_chunks (rowid INTEGER PRIMARY KEY, id TEXT);`);
    db.close();

    const hits = await legalVectorSearch({
      sqlitePath,
      query: "x",
      k: 4,
      deps: {
        embedQuery: () => Promise.resolve(axisVector(0)),
        vecExtensionPath: getLoadablePath(),
        keyHex: TEST_KEY_HEX,
      },
    });
    expect(hits).toEqual([]);
  });

  it("embed échoue → [] (jamais d'exception propagée)", async () => {
    const sqlitePath = join(dir, "search.sqlite");
    buildEncryptedPack(sqlitePath);
    const hits = await legalVectorSearch({
      sqlitePath,
      query: "x",
      k: 4,
      deps: {
        embedQuery: () => Promise.reject(new Error("ollama down")),
        vecExtensionPath: getLoadablePath(),
        keyHex: TEST_KEY_HEX,
      },
    });
    expect(hits).toEqual([]);
  });

  it("dimension d'embedding incohérente → [] (pas de crash vec0)", async () => {
    const sqlitePath = join(dir, "search.sqlite");
    buildEncryptedPack(sqlitePath);
    const hits = await legalVectorSearch({
      sqlitePath,
      query: "x",
      k: 4,
      deps: {
        embedQuery: () => Promise.resolve([0, 1, 0]),
        vecExtensionPath: getLoadablePath(),
        keyHex: TEST_KEY_HEX,
      },
    });
    expect(hits).toEqual([]);
  });

  it("extension vec0 introuvable → [] (chemin extension invalide)", async () => {
    const sqlitePath = join(dir, "search.sqlite");
    buildEncryptedPack(sqlitePath);
    const hits = await legalVectorSearch({
      sqlitePath,
      query: "x",
      k: 4,
      deps: {
        embedQuery: () => Promise.resolve(axisVector(0)),
        vecExtensionPath: join(dir, "does-not-exist.dylib"),
        keyHex: TEST_KEY_HEX,
      },
    });
    expect(hits).toEqual([]);
  });
});

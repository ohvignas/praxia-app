import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// The per-case indexes are encrypted at rest with PRAXIA_DB_KEY (32-byte hex).
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

import {
  createVectorIndex,
  removeDocumentVectors,
  float64ToBlob,
  blobToFloat64,
  float32ToBlob,
  blobToFloat32,
  normalizeL2,
  VECTOR_SCHEMA_SQL,
} from "../../src/api/v1/praxia/cases/vector-index.js";
import type { EmbeddingClient } from "../../src/api/v1/praxia/cases/embedding-client.js";
import type { PraxiaDocumentChunk } from "../../src/api/v1/praxia/cases/document-model.js";

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "praxia-vector-"));
  tempDirs.push(dir);
  return dir;
}

function makeChunk(overrides: Partial<PraxiaDocumentChunk> = {}): PraxiaDocumentChunk {
  return {
    id: "chunk-1",
    caseId: "case-1",
    documentId: "doc-1",
    sourceRootName: "piece.txt",
    sourceRelativePath: "piece.txt",
    pageStart: null,
    pageEnd: null,
    headingPath: [],
    text: "Contenu juridique important pour le dossier",
    tokenEstimate: 10,
    sha256: "abc123",
    ...overrides,
  };
}

function makeMockEmbeddingClient(embeddings: number[][]): EmbeddingClient {
  let callIdx = 0;
  return {
    embed(_text: string): Promise<number[]> {
      return Promise.resolve(embeddings[callIdx++] ?? [0, 0, 0]);
    },
    embedBatch(texts: string[]): Promise<number[][]> {
      return Promise.resolve(texts.map(() => embeddings[callIdx++] ?? [0, 0, 0]));
    },
  };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { force: true, recursive: true })));
});

describe("float64ToBlob / blobToFloat64", () => {
  it("round-trips float64 vectors", () => {
    const vec = [0.1, -0.5, 3.14159, 0, 1e-10];
    const blob = float64ToBlob(vec);
    const result = blobToFloat64(blob);
    expect(result).toHaveLength(vec.length);
    for (let i = 0; i < vec.length; i++) {
      expect(result[i]).toBeCloseTo(vec[i]!, 10);
    }
  });

  it("handles empty vector", () => {
    const blob = float64ToBlob([]);
    expect(blobToFloat64(blob)).toEqual([]);
  });
});

describe("float32 + normalizeL2", () => {
  it("round-trip float32 (précision ~1e-6)", () => {
    const vec = [0.1, -0.5, 3.14159, 0, 1e-3];
    const out = blobToFloat32(float32ToBlob(vec));
    expect(out).toHaveLength(vec.length);
    for (let i = 0; i < vec.length; i++) expect(out[i]).toBeCloseTo(vec[i]!, 5);
  });

  it("float32 = 4 octets/dim (moitié de float64)", () => {
    expect(float32ToBlob([1, 2, 3]).length).toBe(12);
    expect(float64ToBlob([1, 2, 3]).length).toBe(24);
  });

  it("normalizeL2 rend un vecteur unitaire", () => {
    const n = normalizeL2([3, 4]); // norme 5
    expect(n[0]).toBeCloseTo(0.6, 6);
    expect(n[1]).toBeCloseTo(0.8, 6);
  });

  it("normalizeL2 d'un vecteur nul reste nul (pas de NaN)", () => {
    expect(normalizeL2([0, 0, 0])).toEqual([0, 0, 0]);
  });
});

describe("createVectorIndex", () => {
  it("quarantines a corrupt sqlite file and recreates a usable vector index", async () => {
    const dataDir = await tempDir();
    const searchDir = join(dataDir, "search");
    await mkdir(searchDir, { recursive: true });
    const dbPath = join(searchDir, "chunk-vectors.sqlite");
    await writeFile(dbPath, "not a sqlite database");

    const client = makeMockEmbeddingClient([
      [1, 0, 0], // empty search
      [1, 0, 0], // recovered chunk
      [1, 0, 0], // recovered query
    ]);
    const index = await createVectorIndex({ dataDir, embeddingClient: client });

    expect(await index.search({ caseId: "case-1", query: "test", limit: 3 })).toEqual([]);

    await index.upsertChunks([makeChunk({ id: "chunk-recovered", text: "Index recreated after corruption" })]);
    const results = await index.search({ caseId: "case-1", query: "recreated", limit: 3 });
    const files = await readdir(searchDir);
    const quarantined = files.filter((file) => file.startsWith("chunk-vectors.sqlite.corrupt-"));

    expect(results).toHaveLength(1);
    expect(results[0]!.chunkId).toBe("chunk-recovered");
    expect(quarantined).toHaveLength(1);
    expect(await readFile(join(searchDir, quarantined[0]!), "utf8")).toBe("not a sqlite database");
  });

  it("stores the index encrypted at rest (not a plaintext SQLite file)", async () => {
    const dataDir = await tempDir();
    const client = makeMockEmbeddingClient([[1, 0, 0]]);
    const index = await createVectorIndex({ dataDir, embeddingClient: client });
    await index.upsertChunks([makeChunk()]);

    const header = await readFile(join(dataDir, "search", "chunk-vectors.sqlite"));
    // A plaintext SQLite file starts with the magic "SQLite format 3\0".
    // A SQLCipher-encrypted DB has an opaque (random) first page — full client
    // document text must never sit in a plaintext index (secret professionnel).
    expect(header.subarray(0, 16).toString("latin1")).not.toBe("SQLite format 3\0");
  });

  it("upserts chunks and searches by cosine similarity", async () => {
    const dataDir = await tempDir();
    // Document embedding: [1, 0, 0]. Query embedding: [0.9, 0.1, 0] — similar.
    const client = makeMockEmbeddingClient([
      [1, 0, 0],    // chunk embed
      [0.9, 0.1, 0], // query embed
    ]);
    const index = await createVectorIndex({ dataDir, embeddingClient: client });

    const chunk = makeChunk();
    await index.upsertChunks([chunk]);

    const results = await index.search({ caseId: "case-1", query: "juridique", limit: 10 });
    expect(results).toHaveLength(1);
    expect(results[0]!.chunkId).toBe("chunk-1");
    expect(results[0]!.documentId).toBe("doc-1");
    expect(results[0]!.score).toBeGreaterThan(0.9);
    expect(results[0]!.retrievalMode).toBe("vector");
  });

  it("returns empty for different case_id", async () => {
    const dataDir = await tempDir();
    const client = makeMockEmbeddingClient([
      [1, 0, 0],
      [1, 0, 0],
    ]);
    const index = await createVectorIndex({ dataDir, embeddingClient: client });

    await index.upsertChunks([makeChunk({ caseId: "case-1" })]);

    const results = await index.search({ caseId: "case-other", query: "test", limit: 10 });
    expect(results).toHaveLength(0);
  });

  it("ranks by cosine similarity", async () => {
    const dataDir = await tempDir();
    const client = makeMockEmbeddingClient([
      [1, 0, 0],   // chunk A — same direction as query
      [0, 1, 0],   // chunk B — orthogonal to query
      [1, 0, 0],   // query embed
    ]);
    const index = await createVectorIndex({ dataDir, embeddingClient: client });

    await index.upsertChunks([
      makeChunk({ id: "chunk-a", text: "Pertinent" }),
      makeChunk({ id: "chunk-b", text: "Non pertinent" }),
    ]);

    const results = await index.search({ caseId: "case-1", query: "pertinent", limit: 10 });
    expect(results).toHaveLength(2);
    expect(results[0]!.chunkId).toBe("chunk-a");
    expect(results[0]!.score).toBeGreaterThan(results[1]!.score);
  });

  it("respects limit parameter", async () => {
    const dataDir = await tempDir();
    const client = makeMockEmbeddingClient([
      [1, 0, 0], [0.9, 0.1, 0], [0.8, 0.2, 0], // 3 chunks
      [1, 0, 0], // query
    ]);
    const index = await createVectorIndex({ dataDir, embeddingClient: client });

    await index.upsertChunks([
      makeChunk({ id: "c1" }),
      makeChunk({ id: "c2" }),
      makeChunk({ id: "c3" }),
    ]);

    const results = await index.search({ caseId: "case-1", query: "test", limit: 2 });
    expect(results).toHaveLength(2);
  });

  it("handles upsert (replace existing chunk)", async () => {
    const dataDir = await tempDir();
    const client = makeMockEmbeddingClient([
      [1, 0, 0],    // first insert
      [0, 1, 0],    // second insert (replace)
      [0, 1, 0],    // query — matches second embedding
    ]);
    const index = await createVectorIndex({ dataDir, embeddingClient: client });

    await index.upsertChunks([makeChunk({ id: "chunk-1" })]);
    await index.upsertChunks([makeChunk({ id: "chunk-1", text: "Updated" })]);

    const results = await index.search({ caseId: "case-1", query: "updated", limit: 10 });
    expect(results).toHaveLength(1);
    expect(results[0]!.score).toBeCloseTo(1.0, 5);
  });

  it("migre un index vecteurs en clair existant sans perte", async () => {
    const dataDir = await tempDir();
    const searchDir = join(dataDir, "search");
    await mkdir(searchDir, { recursive: true });
    const dbPath = join(searchDir, "chunk-vectors.sqlite");

    // The legacy embedding: a small float64 vector we can verify round-trips.
    const legacyEmbedding = [0.1, 0.2, 0.3];
    const legacyBlob = float64ToBlob(legacyEmbedding);
    const legacyText = "ANCIEN-VECTEUR texte confidentiel";

    // Create the legacy plaintext index with the real schema + 1 row.
    const plain = new Database(dbPath);
    plain.exec(VECTOR_SCHEMA_SQL);
    plain
      .prepare(
        `INSERT INTO chunk_vectors
           (chunk_id, case_id, document_id, source_root_name, source_relative_path,
            page_start, page_end, heading_path_json, text, embedding, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "legacy-vec-1",
        "case-legacy",
        "doc-legacy",
        "piece.txt",
        "piece.txt",
        null,
        null,
        JSON.stringify([]),
        legacyText,
        legacyBlob,
        new Date().toISOString(),
      );
    plain.close();

    // Drive createVectorIndex — should detect plaintext, migrate losslessly.
    // The mock client: embed returns a vector similar to legacyEmbedding for search.
    const queryEmbedding = [0.1, 0.2, 0.3]; // identical → cosine = 1
    const client = makeMockEmbeddingClient([queryEmbedding]);

    const index = await createVectorIndex({ dataDir, embeddingClient: client });
    const results = await index.search({ caseId: "case-legacy", query: "ancien vecteur", limit: 10 });

    // Row survived migration.
    expect(results).toHaveLength(1);
    expect(results[0]!.chunkId).toBe("legacy-vec-1");
    expect(results[0]!.snippet).toContain("ANCIEN-VECTEUR");

    // Embedding survived byte-identical (cosine = 1.0 with identical vector).
    expect(results[0]!.score).toBeCloseTo(1.0, 5);

    // File is now encrypted — plaintext marker no longer visible on disk.
    const raw = await readFile(dbPath);
    expect(raw.includes(Buffer.from("ANCIEN-VECTEUR"))).toBe(false);
    expect(raw.includes(Buffer.from("SQLite format 3"))).toBe(false);
  });

  it("cache des embeddings de requête : 2 search identiques n'appellent embed qu'UNE fois", async () => {
    const dataDir = await tempDir();
    const queryVec = [0.9, 0.1, 0];
    const embedSpy = vi.fn().mockResolvedValue(queryVec);

    const client: EmbeddingClient = {
      embed: embedSpy,
      embedBatch: (texts: string[]) => Promise.resolve(texts.map(() => [1, 0, 0])),
    };

    const index = await createVectorIndex({ dataDir, embeddingClient: client });
    await index.upsertChunks([makeChunk()]);

    // First search — embed must be called once
    await index.search({ caseId: "case-1", query: "juridique", limit: 10 });
    expect(embedSpy).toHaveBeenCalledTimes(1);

    // Second identical search — embed must NOT be called again (cache hit)
    await index.search({ caseId: "case-1", query: "juridique", limit: 10 });
    expect(embedSpy).toHaveBeenCalledTimes(1);

    // Different query — embed IS called (different cache key)
    await index.search({ caseId: "case-1", query: "contrat", limit: 10 });
    expect(embedSpy).toHaveBeenCalledTimes(2);
  });

  it("ré-ingérer un document avec MOINS de chunks ne laisse pas de vecteurs fantômes", async () => {
    const dataDir = await tempDir();
    const client = makeMockEmbeddingClient([
      [1, 0, 0], [0, 1, 0], [0, 0, 1], // v1 : 3 chunks
      [1, 0, 0],                       // v2 : 1 chunk
      [1, 0, 0],                       // query
    ]);
    const index = await createVectorIndex({ dataDir, embeddingClient: client });

    await index.upsertChunks([
      makeChunk({ id: "doc1-block-0", documentId: "doc-1", text: "a" }),
      makeChunk({ id: "doc1-block-1", documentId: "doc-1", text: "b" }),
      makeChunk({ id: "doc1-block-2", documentId: "doc-1", text: "c" }),
    ]);
    // Ré-ingestion : le nouveau découpage ne produit qu'un seul chunk.
    await index.upsertChunks([
      makeChunk({ id: "doc1-block-0", documentId: "doc-1", text: "a only" }),
    ]);

    const results = await index.search({ caseId: "case-1", query: "test", limit: 10 });
    expect(results).toHaveLength(1);
    expect(results[0]!.chunkId).toBe("doc1-block-0");
  });

  it("removeDocumentVectors purge sur disque les vecteurs d'un document (chemin de suppression réel)", async () => {
    const dataDir = await tempDir();
    const client = makeMockEmbeddingClient([
      [1, 0, 0], // doc-keep
      [0, 1, 0], // doc-drop
      [0, 1, 0], // query (après suppression)
    ]);
    const index = await createVectorIndex({ dataDir, embeddingClient: client });
    await index.upsertChunks([
      makeChunk({ id: "k1", documentId: "doc-keep", text: "à garder" }),
      makeChunk({ id: "d1", documentId: "doc-drop", text: "à retirer" }),
    ]);

    await removeDocumentVectors(dataDir, "doc-drop");

    // Même DB chiffrée (WAL voit la suppression validée par l'autre connexion).
    const results = await index.search({ caseId: "case-1", query: "retirer", limit: 10 });
    expect(results.map((r) => r.documentId)).toEqual(["doc-keep"]);
  });

  it("removeDocumentVectors ne lève pas si aucun index vectoriel n'existe encore", async () => {
    const dataDir = await tempDir();
    await expect(removeDocumentVectors(dataDir, "doc-x")).resolves.toBeUndefined();
  });

  it("rejette une requête dont la dimension d'embedding diffère de l'index", async () => {
    const dataDir = await tempDir();
    const client = makeMockEmbeddingClient([
      [1, 0, 0],  // chunk : dim 3
      [0.5, 0.5], // query : dim 2 — incohérent (modèle changé)
    ]);
    const index = await createVectorIndex({ dataDir, embeddingClient: client });
    await index.upsertChunks([makeChunk()]);

    await expect(index.search({ caseId: "case-1", query: "x", limit: 5 })).rejects.toThrow(/dimension/i);
  });

  it("stocke les embeddings normalisés → score = dot-product cohérent", async () => {
    const dataDir = await tempDir();
    const client = makeMockEmbeddingClient([[3, 4, 0], [1, 0, 0]]); // doc, query
    const index = await createVectorIndex({ dataDir, embeddingClient: client });
    await index.upsertChunks([makeChunk()]);

    // [3,4,0] normalisé = [0.6,0.8,0] ; query [1,0,0] → dot = 0.6.
    const hits = await index.search({ caseId: "case-1", query: "x", limit: 1 });
    expect(hits[0]!.score).toBeCloseTo(0.6, 5);
  });

  it("migre un index float64 legacy en float32 normalisé sans perte", async () => {
    const dataDir = await tempDir();
    const searchDir = join(dataDir, "search");
    await mkdir(searchDir, { recursive: true });
    const dbPath = join(searchDir, "chunk-vectors.sqlite");

    // Index legacy : SQLite EN CLAIR avec un embedding float64 NON normalisé.
    const plain = new Database(dbPath);
    plain.exec(VECTOR_SCHEMA_SQL);
    plain
      .prepare(
        `INSERT INTO chunk_vectors
           (chunk_id, case_id, document_id, source_root_name, source_relative_path,
            page_start, page_end, heading_path_json, text, embedding, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "legacy-1",
        "case-L",
        "doc-L",
        "p.txt",
        "p.txt",
        null,
        null,
        "[]",
        "VECTEUR-LEGACY",
        float64ToBlob([3, 4, 0]),
        new Date().toISOString(),
      );
    plain.close();

    // Query [1,0,0] : avec [3,4,0] normalisé = [0.6,0.8,0] → dot = 0.6.
    const client = makeMockEmbeddingClient([[1, 0, 0]]);
    const index = await createVectorIndex({ dataDir, embeddingClient: client });
    const results = await index.search({ caseId: "case-L", query: "legacy", limit: 5 });

    expect(results).toHaveLength(1);
    expect(results[0]!.chunkId).toBe("legacy-1");
    expect(results[0]!.snippet).toContain("VECTEUR-LEGACY");
    expect(results[0]!.score).toBeCloseTo(0.6, 5); // normalisé à la migration
  });
});

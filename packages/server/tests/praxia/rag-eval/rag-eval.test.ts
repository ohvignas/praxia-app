// Harnais d'évaluation RAG : mesure le recall@5 du retrieval de pièces sur un
// golden set juridique synthétique (30 requêtes), AVANT tout changement RAG.
//
// Trois configurations :
//   - "fts-only"      : FTS5 seul (ni vecteurs, ni reranker)
//   - "hybrid"        : FTS5 + vecteurs factices déterministes (tri-grammes) fusionnés par RRF
//   - "hybrid+rerank" : + cross-encoder réel — UNIQUEMENT si PRAXIA_EVAL_FULL=1
//                       (jamais en CI : téléchargement du modèle interdit).
//
// Les vecteurs factices (sac de tri-grammes de caractères, 256 dim, normalisé)
// sont grossiers mais déterministes : ils capturent la morphologie française
// (« résilier » ≈ « résiliation ») sans réseau ni modèle.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { createCaseRetrieval, type CaseRetrieval } from "../../../src/api/v1/praxia/cases/case-retrieval.js";
import { createCaseReranker } from "../../../src/api/v1/praxia/cases/case-reranker.js";
import { blocksFromMarkdown, chunkDocument } from "../../../src/api/v1/praxia/cases/document-chunker.js";
import type { PraxiaDocumentChunk } from "../../../src/api/v1/praxia/cases/document-model.js";
import type { EmbeddingClient } from "../../../src/api/v1/praxia/cases/embedding-client.js";
import { createVectorIndex } from "../../../src/api/v1/praxia/cases/vector-index.js";

interface GoldenSet {
  documents: Array<{ name: string; markdown: string }>;
  queries: Array<{ q: string; expectDocument: string; expectHeadingContains: string }>;
}

const goldenSet = JSON.parse(
  readFileSync(new URL("./golden-set.json", import.meta.url), "utf8"),
) as GoldenSet;

const CASE_ID = "case-eval";
const TOP_K = 5;

// Les index de recherche sont chiffrés au repos avec PRAXIA_DB_KEY (32 octets hex).
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), "praxia-rag-eval-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

// --- Embedding factice déterministe : sac de tri-grammes de caractères, 256 dim, L2-normalisé ---

const TRIGRAM_DIM = 256;

function trigramEmbedding(text: string): number[] {
  const vec = new Array<number>(TRIGRAM_DIM).fill(0);
  const normalized = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const padded = ` ${normalized} `;
  for (let i = 0; i + 3 <= padded.length; i++) {
    let h = 0;
    for (let j = 0; j < 3; j++) {
      h = (h * 31 + padded.charCodeAt(i + j)) >>> 0;
    }
    vec[h % TRIGRAM_DIM]! += 1;
  }
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  return norm === 0 ? vec : vec.map((v) => v / norm);
}

function createTrigramEmbeddingClient(): EmbeddingClient {
  return {
    embed(text) {
      return Promise.resolve(trigramEmbedding(text));
    },
    embedBatch(texts) {
      return Promise.resolve(texts.map(trigramEmbedding));
    },
  };
}

// --- Ingestion : même chemin réel que la prod (blocksFromMarkdown → chunkDocument → upsertChunks) ---

function chunksForDocument(doc: { name: string; markdown: string }): PraxiaDocumentChunk[] {
  const blocks = blocksFromMarkdown(doc.name, doc.markdown);
  return chunkDocument({
    documentId: doc.name,
    caseId: CASE_ID,
    sourceRootName: "Dossier Eval",
    sourceRelativePath: doc.name,
    blocks,
    sha256: createHash("sha256").update(doc.markdown).digest("hex"),
  });
}

async function ingestGoldenSet(retrieval: CaseRetrieval): Promise<void> {
  for (const doc of goldenSet.documents) {
    await retrieval.upsertChunks(CASE_ID, chunksForDocument(doc));
  }
}

// Hit = le top-5 contient un chunk du bon document DONT le headingPath joint
// contient le titre attendu (insensible à la casse).
async function recallAt5(retrieval: CaseRetrieval): Promise<number> {
  let hits = 0;
  for (const query of goldenSet.queries) {
    const results = await retrieval.search({ caseId: CASE_ID, query: query.q, limit: TOP_K });
    const expectedHeading = query.expectHeadingContains.toLowerCase();
    const found = results.some(
      (hit) =>
        hit.documentId === query.expectDocument &&
        hit.headingPath.join(" > ").toLowerCase().includes(expectedHeading),
    );
    if (found) hits += 1;
  }
  return hits / goldenSet.queries.length;
}

describe("rag eval — recall@5 sur le golden set juridique", () => {
  it("le golden set est cohérent : chaque requête est répondable", () => {
    expect(goldenSet.documents.length).toBeGreaterThanOrEqual(8);
    expect(goldenSet.queries.length).toBeGreaterThanOrEqual(30);

    const headingsByDocument = new Map<string, string[]>();
    for (const doc of goldenSet.documents) {
      const joined = chunksForDocument(doc).map((chunk) => chunk.headingPath.join(" > ").toLowerCase());
      expect(joined.length).toBeGreaterThan(0);
      headingsByDocument.set(doc.name, joined);
    }

    for (const query of goldenSet.queries) {
      const headings = headingsByDocument.get(query.expectDocument);
      expect(headings, `document inconnu pour la requête « ${query.q} »`).toBeDefined();
      const expected = query.expectHeadingContains.toLowerCase();
      expect(
        headings!.some((h) => h.includes(expected)),
        `titre « ${query.expectHeadingContains} » introuvable dans ${query.expectDocument} (requête « ${query.q} »)`,
      ).toBe(true);
    }
  });

  it("mesure recall@5 : fts-only et hybride (vecteurs factices)", async () => {
    // Config a) FTS5 seul.
    const ftsRetrieval = createCaseRetrieval({ dataDir: await tempDir() });
    await ingestGoldenSet(ftsRetrieval);
    const ftsRecall = await recallAt5(ftsRetrieval);
    ftsRetrieval.close();

    // Config b) hybride : FTS5 + index vectoriel réel branché sur l'embedding factice.
    const hybridDir = await tempDir();
    const vectorRetriever = await createVectorIndex({
      dataDir: hybridDir,
      embeddingClient: createTrigramEmbeddingClient(),
    });
    const hybridRetrieval = createCaseRetrieval({ dataDir: hybridDir, vectorRetriever });
    await ingestGoldenSet(hybridRetrieval);
    const hybridRecall = await recallAt5(hybridRetrieval);
    hybridRetrieval.close();

    console.log(`recall@5 fts-only=${ftsRecall.toFixed(3)} hybrid=${hybridRecall.toFixed(3)} (n=${goldenSet.queries.length})`);

    // Planchers : base de comparaison, pas un objectif de qualité.
    expect(ftsRecall).toBeGreaterThanOrEqual(0.5);
    // L'embedding factice est grossier : l'hybride ne doit simplement pas s'effondrer.
    expect(hybridRecall).toBeGreaterThanOrEqual(ftsRecall - 0.1);
  });

  // Cross-encoder RÉEL (téléchargement du modèle) : jamais en CI.
  it.skipIf(process.env.PRAXIA_EVAL_FULL !== "1")(
    "mesure recall@5 : hybride + reranker réel (PRAXIA_EVAL_FULL=1)",
    async () => {
      const dataDir = await tempDir();
      const vectorRetriever = await createVectorIndex({
        dataDir,
        embeddingClient: createTrigramEmbeddingClient(),
      });
      const retrieval = createCaseRetrieval({ dataDir, vectorRetriever, reranker: createCaseReranker() });
      await ingestGoldenSet(retrieval);
      const rerankRecall = await recallAt5(retrieval);
      retrieval.close();

      console.log(`recall@5 hybrid+rerank=${rerankRecall.toFixed(3)} (n=${goldenSet.queries.length})`);
      expect(rerankRecall).toBeGreaterThanOrEqual(0.5);
    },
    300_000,
  );
});

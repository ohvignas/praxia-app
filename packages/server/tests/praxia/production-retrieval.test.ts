// La recherche dossier « premium » (hybride FTS5+vecteurs+RRF, reranker
// cross-encoder) n'existait qu'en dev (dev-server.ts l.892-905) : l'app packagée
// tournait en FTS5 seul. Ces tests verrouillent le contrat de production :
// buildCaseRetrievalDeps construit vectorRetriever + reranker PAR DÉFAUT, avec
// les mêmes gates que le dev-server, sans jamais bloquer la recherche.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildCaseRetrievalDeps, makeProductionContext } from "../../src/context/production-context.js";
import type { CaseReranker } from "../../src/api/v1/praxia/cases/case-reranker.js";
import type { CaseVectorRetriever } from "../../src/api/v1/praxia/cases/vector-retrieval.js";

// 32-byte key as 64 hex chars (SQLCipher).
const DB_KEY_HEX = "ab".repeat(32);

let dataDir: string;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "praxia-prod-rag-"));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

// Fakes : on ne charge JAMAIS le vrai modèle transformers.js dans les tests.
function fakeVectorRetriever(): CaseVectorRetriever {
  return {
    upsertChunks: () => Promise.resolve(),
    search: () => Promise.resolve([]),
  };
}
function fakeReranker(): CaseReranker {
  return { rerank: (_query, hits, topK) => Promise.resolve(hits.slice(0, topK)) };
}

describe("buildCaseRetrievalDeps (recherche dossier en production)", () => {
  it("par défaut : vector retriever ET reranker présents (hybride + cross-encoder)", () => {
    const deps = buildCaseRetrievalDeps(
      { PRAXIA_DATA_DIR: dataDir },
      { createVectorRetriever: fakeVectorRetriever, createReranker: fakeReranker },
    );
    expect(deps.vectorRetriever).toBeTruthy();
    expect(deps.reranker).toBeTruthy();
  });

  it("PRAXIA_RERANK=0 → pas de reranker (même contrat que le dev-server)", () => {
    const deps = buildCaseRetrievalDeps(
      { PRAXIA_DATA_DIR: dataDir, PRAXIA_RERANK: "0" },
      { createVectorRetriever: fakeVectorRetriever, createReranker: fakeReranker },
    );
    expect(deps.vectorRetriever).toBeTruthy();
    expect(deps.reranker).toBeUndefined();
  });

  it("PRAXIA_CASE_VECTOR_SEARCH=off → pas de vector retriever (opt-out explicite)", () => {
    const deps = buildCaseRetrievalDeps(
      { PRAXIA_DATA_DIR: dataDir, PRAXIA_CASE_VECTOR_SEARCH: "off" },
      { createVectorRetriever: fakeVectorRetriever, createReranker: fakeReranker },
    );
    expect(deps.vectorRetriever).toBeUndefined();
    expect(deps.reranker).toBeTruthy();
  });

  it("échec de création du reranker → warn + recherche construite sans reranker", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const deps = buildCaseRetrievalDeps(
      { PRAXIA_DATA_DIR: dataDir },
      {
        createVectorRetriever: fakeVectorRetriever,
        createReranker: () => {
          throw new Error("modèle introuvable");
        },
      },
    );
    expect(deps.vectorRetriever).toBeTruthy();
    expect(deps.reranker).toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });
});

describe("makeProductionContext (câblage par défaut, vraies factories)", () => {
  it("expose caseDocumentEvidence par défaut (la prod n'est plus FTS5 seul)", () => {
    const ctx = makeProductionContext({ env: { PRAXIA_DATA_DIR: dataDir, PRAXIA_DB_KEY: DB_KEY_HEX } });
    expect(ctx.caseDocumentEvidence).toBeDefined();
    expect(typeof ctx.caseDocumentEvidence?.retrieve).toBe("function");
  });
});

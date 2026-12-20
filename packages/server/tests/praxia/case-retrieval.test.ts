import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createCaseRetrieval } from "../../src/api/v1/praxia/cases/case-retrieval.js";
import type { CaseReranker } from "../../src/api/v1/praxia/cases/case-reranker.js";
import type { CaseVectorRetriever } from "../../src/api/v1/praxia/cases/vector-retrieval.js";

// Case search indexes are encrypted at rest with PRAXIA_DB_KEY (32-byte hex).
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), "praxia-rag-v3-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("case retrieval", () => {
  it("returns sourced evidence from indexed chunks", async () => {
    const dataDir = await tempDir();
    const index = createCaseRetrieval({ dataDir });
    await index.upsertChunks("case-a", [
      {
        id: "chunk-1",
        caseId: "case-a",
        documentId: "doc-1",
        sourceRootName: "Client A",
        sourceRelativePath: "Fiscal/2025/avis.md",
        pageStart: 2,
        pageEnd: 2,
        headingPath: ["Avis 2025"],
        text: "Somme qu'il vous reste à payer : 1 196,00 €. Date limite : 15 septembre 2025.",
        tokenEstimate: 20,
        sha256: "a".repeat(64),
      },
    ]);

    const hits = await index.search({ caseId: "case-a", query: "combien reste à payer impôt 2025", limit: 3 });

    expect(hits[0]).toMatchObject({
      chunkId: "chunk-1",
      sourceLabel: "Client A/Fiscal/2025/avis.md",
      pageRange: "p. 2",
      retrievalMode: "fts5",
    });
    expect(hits[0]?.snippet).toContain("1 196,00 €");
  });

  it("does not return chunks from another case", async () => {
    const dataDir = await tempDir();
    const index = createCaseRetrieval({ dataDir });
    await index.upsertChunks("case-b", [
      {
        id: "chunk-b",
        caseId: "case-b",
        documentId: "doc-b",
        sourceRootName: "Other",
        sourceRelativePath: "secret.md",
        pageStart: null,
        pageEnd: null,
        headingPath: [],
        text: "Clause confidentielle du dossier B.",
        tokenEstimate: 8,
        sha256: "b".repeat(64),
      },
    ]);

    await expect(index.search({ caseId: "case-a", query: "clause confidentielle", limit: 5 })).resolves.toEqual([]);
  });

  it("défense cross-case : un hit tagué d'un AUTRE dossier est écarté de la fusion", async () => {
    const dataDir = await tempDir();
    const leakyVector: CaseVectorRetriever = {
      upsertChunks: () => Promise.resolve(),
      search: () =>
        Promise.resolve([
          {
            chunkId: "leak",
            caseId: "case-AUTRE",
            documentId: "doc-x",
            sourceLabel: "Autre dossier",
            pageRange: null,
            headingPath: [],
            snippet: "clause confidentielle d'un autre client",
            score: 0.99,
            retrievalMode: "vector" as const,
          },
        ]),
    };
    const index = createCaseRetrieval({ dataDir, vectorRetriever: leakyVector });
    const hits = await index.search({ caseId: "case-ICI", query: "clause confidentielle", limit: 5 });
    expect(hits.every((h) => h.chunkId !== "leak")).toBe(true);
  });

  it("preserves provenance for identical files from different folders", async () => {
    const dataDir = await tempDir();
    const index = createCaseRetrieval({ dataDir });
    const sharedSha = "c".repeat(64);
    const sharedText = "Le contrat prévoit une durée de 12 mois renouvelable.";

    await index.upsertChunks("case-c", [
      {
        id: "chunk-c1",
        caseId: "case-c",
        documentId: "doc-c1",
        sourceRootName: "Dossier Principal",
        sourceRelativePath: "Contrats/bail.md",
        pageStart: 1,
        pageEnd: 1,
        headingPath: ["Bail"],
        text: sharedText,
        tokenEstimate: 12,
        sha256: sharedSha,
      },
      {
        id: "chunk-c2",
        caseId: "case-c",
        documentId: "doc-c2",
        sourceRootName: "Copie Notaire",
        sourceRelativePath: "Contrats/bail.md",
        pageStart: 1,
        pageEnd: 1,
        headingPath: ["Bail"],
        text: sharedText,
        tokenEstimate: 12,
        sha256: sharedSha,
      },
    ]);

    const hits = await index.search({ caseId: "case-c", query: "durée contrat mois", limit: 10 });
    const labels = hits.map((h) => h.sourceLabel);
    expect(labels).toContain("Dossier Principal/Contrats/bail.md");
    expect(labels).toContain("Copie Notaire/Contrats/bail.md");
  });

  it("deleting one provenance does not remove the other", async () => {
    const dataDir = await tempDir();
    const index = createCaseRetrieval({ dataDir });
    const sharedText = "Clause de non-concurrence applicable pendant 2 ans.";

    await index.upsertChunks("case-d", [
      {
        id: "chunk-d1",
        caseId: "case-d",
        documentId: "doc-d1",
        sourceRootName: "Original",
        sourceRelativePath: "clause.md",
        pageStart: null,
        pageEnd: null,
        headingPath: [],
        text: sharedText,
        tokenEstimate: 10,
        sha256: "d".repeat(64),
      },
      {
        id: "chunk-d2",
        caseId: "case-d",
        documentId: "doc-d2",
        sourceRootName: "Copie",
        sourceRelativePath: "clause.md",
        pageStart: null,
        pageEnd: null,
        headingPath: [],
        text: sharedText,
        tokenEstimate: 10,
        sha256: "d".repeat(64),
      },
    ]);

    await index.removeDocument("case-d", "doc-d1");
    const hits = await index.search({ caseId: "case-d", query: "non-concurrence", limit: 5 });
    expect(hits.length).toBe(1);
    expect(hits[0]?.sourceLabel).toBe("Copie/clause.md");
  });
});

// La recherche en production embarque par défaut vecteurs + reranker : un échec
// au moment de la requête (Ollama coupé, modèle ONNX absent…) ne doit JAMAIS
// faire échouer la recherche — repli sur la fusion FTS5/RRF + un seul warn.
describe("case retrieval — pannes au moment de la requête", () => {
  function twoChunks(caseId: string) {
    return [
      {
        id: "chunk-p1",
        caseId,
        documentId: "doc-p1",
        sourceRootName: "Client P",
        sourceRelativePath: "facture-1.md",
        pageStart: null,
        pageEnd: null,
        headingPath: [],
        text: "Facture impayée : montant restant dû de 500 € au titre du loyer.",
        tokenEstimate: 14,
        sha256: "e".repeat(64),
      },
      {
        id: "chunk-p2",
        caseId,
        documentId: "doc-p2",
        sourceRootName: "Client P",
        sourceRelativePath: "facture-2.md",
        pageStart: null,
        pageEnd: null,
        headingPath: [],
        text: "Relance pour loyer impayé : le montant dû s'élève à 750 €.",
        tokenEstimate: 14,
        sha256: "f".repeat(64),
      },
    ];
  }

  it("reranker qui rejette → repli sur la fusion (un warn, pas d'erreur)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const dataDir = await tempDir();
    const failingReranker: CaseReranker = {
      rerank: () => Promise.reject(new Error("onnx runtime crashed")),
    };
    const index = createCaseRetrieval({ dataDir, reranker: failingReranker });
    await index.upsertChunks("case-p", twoChunks("case-p"));

    const hits = await index.search({ caseId: "case-p", query: "loyer impayé montant dû", limit: 1 });
    expect(hits.length).toBe(1);
    expect(hits[0]?.retrievalMode).toBe("fts5");

    // Deuxième recherche : pas de spam de warns (un seul au total).
    await index.search({ caseId: "case-p", query: "loyer impayé montant dû", limit: 1 });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("vector retriever qui rejette → les résultats FTS5 restent servis", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const dataDir = await tempDir();
    const failingVector: CaseVectorRetriever = {
      upsertChunks: () => Promise.resolve(),
      search: () => Promise.reject(new Error("Ollama embedding failed: 503")),
    };
    const index = createCaseRetrieval({ dataDir, vectorRetriever: failingVector });
    await index.upsertChunks("case-q", twoChunks("case-q"));

    const hits = await index.search({ caseId: "case-q", query: "loyer impayé montant dû", limit: 5 });
    expect(hits.length).toBe(2);
    expect(hits.every((h) => h.retrievalMode === "fts5")).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

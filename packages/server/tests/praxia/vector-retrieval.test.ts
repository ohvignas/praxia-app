import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { createCaseRetrieval } from "../../src/api/v1/praxia/cases/case-retrieval.js";
import type { PraxiaDocumentChunk, PraxiaEvidenceHit } from "../../src/api/v1/praxia/cases/document-model.js";
import { createNullVectorRetriever, reciprocalRankFusion } from "../../src/api/v1/praxia/cases/vector-retrieval.js";
import type { CaseVectorRetriever } from "../../src/api/v1/praxia/cases/vector-retrieval.js";

// Case search indexes are encrypted at rest with PRAXIA_DB_KEY (32-byte hex).
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), "praxia-vec-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

function fakeVectorRetriever(results: PraxiaEvidenceHit[]): CaseVectorRetriever {
  const stored: PraxiaDocumentChunk[] = [];
  return {
    upsertChunks(chunks) { stored.push(...chunks); return Promise.resolve(); },
    search() { return Promise.resolve(results); },
  };
}

describe("vector retrieval", () => {
  it("null retriever returns empty", async () => {
    const retriever = createNullVectorRetriever();
    const hits = await retriever.search({ caseId: "c1", query: "test", limit: 5 });
    expect(hits).toEqual([]);
  });

  it("reciprocal rank fusion combines results", () => {
    const fts: PraxiaEvidenceHit[] = [
      { chunkId: "a", documentId: "d1", sourceLabel: "s1", pageRange: null, headingPath: [], snippet: "fts a", score: 5, retrievalMode: "fts5" },
      { chunkId: "b", documentId: "d2", sourceLabel: "s2", pageRange: null, headingPath: [], snippet: "fts b", score: 3, retrievalMode: "fts5" },
    ];
    const vec: PraxiaEvidenceHit[] = [
      { chunkId: "b", documentId: "d2", sourceLabel: "s2", pageRange: null, headingPath: [], snippet: "vec b", score: 0.9, retrievalMode: "vector" },
      { chunkId: "c", documentId: "d3", sourceLabel: "s3", pageRange: null, headingPath: [], snippet: "vec c", score: 0.8, retrievalMode: "vector" },
    ];

    const fused = reciprocalRankFusion(fts, vec);
    expect(fused.length).toBe(3);
    const bHit = fused.find((h) => h.chunkId === "b");
    expect(bHit?.retrievalMode).toBe("hybrid");
    expect(bHit!.score).toBeGreaterThan(fused.find((h) => h.chunkId === "a")!.score);
  });

  it("hybrid retrieval uses both FTS5 and vector", async () => {
    const dataDir = await tempDir();
    const vectorHits: PraxiaEvidenceHit[] = [
      { chunkId: "chunk-vec", documentId: "dv", sourceLabel: "Vector/doc.md", pageRange: null, headingPath: [], snippet: "vector result", score: 0.95, retrievalMode: "vector" },
    ];

    const retrieval = createCaseRetrieval({
      dataDir,
      vectorRetriever: fakeVectorRetriever(vectorHits),
    });

    await retrieval.upsertChunks("case-h", [
      {
        id: "chunk-fts",
        caseId: "case-h",
        documentId: "df",
        sourceRootName: "FTS",
        sourceRelativePath: "doc.md",
        pageStart: null,
        pageEnd: null,
        headingPath: [],
        text: "FTS result about taxes locales.",
        tokenEstimate: 6,
        sha256: "h".repeat(64),
      },
    ]);

    const hits = await retrieval.search({ caseId: "case-h", query: "taxes locales", limit: 10 });
    const modes = new Set(hits.map((h) => h.retrievalMode));
    expect(modes.has("hybrid")).toBe(true);
    expect(hits.length).toBeGreaterThanOrEqual(1);
  });
});

import { describe, expect, it } from "vitest";

import { buildRagPrompt } from "../../src/api/v1/praxia/cases/rag-prompt.js";
import type { PraxiaEvidenceHit } from "../../src/api/v1/praxia/cases/document-model.js";

describe("buildRagPrompt", () => {
  it("includes searchCaseDocuments tool label", () => {
    const hits: PraxiaEvidenceHit[] = [
      {
        chunkId: "c1",
        documentId: "d1",
        sourceLabel: "Client/doc.pdf",
        pageRange: "p. 2",
        headingPath: ["Section"],
        snippet: "Montant total : 500 €",
        score: 1,
        retrievalMode: "fts5",
      },
    ];

    const prompt = buildRagPrompt(hits);
    expect(prompt).toContain("searchCaseDocuments");
  });

  it("includes source label in evidence blocks", () => {
    const hits: PraxiaEvidenceHit[] = [
      {
        chunkId: "c1",
        documentId: "d1",
        sourceLabel: "Dossier A/Fiscal/avis.pdf",
        pageRange: "pp. 1-3",
        headingPath: [],
        snippet: "Taxe foncière 2025",
        score: 2,
        retrievalMode: "fts5",
      },
    ];

    const prompt = buildRagPrompt(hits);
    expect(prompt).toContain("[Dossier A/Fiscal/avis.pdf, pp. 1-3]");
    expect(prompt).toContain("Taxe foncière 2025");
  });

  it("returns empty string when no evidence", () => {
    expect(buildRagPrompt([])).toBe("");
  });

  it("does not inject fake sources", () => {
    const prompt = buildRagPrompt([]);
    expect(prompt).not.toContain("[");
    expect(prompt).not.toContain("source");
  });

  it("includes citation instruction", () => {
    const hits: PraxiaEvidenceHit[] = [
      {
        chunkId: "c1",
        documentId: "d1",
        sourceLabel: "doc.md",
        pageRange: null,
        headingPath: [],
        snippet: "Test",
        score: 1,
        retrievalMode: "fts5",
      },
    ];

    const prompt = buildRagPrompt(hits);
    expect(prompt).toContain("Citation obligatoire");
  });

  it("omits page range when null", () => {
    const hits: PraxiaEvidenceHit[] = [
      {
        chunkId: "c1",
        documentId: "d1",
        sourceLabel: "notes.md",
        pageRange: null,
        headingPath: [],
        snippet: "Some content",
        score: 1,
        retrievalMode: "fts5",
      },
    ];

    const prompt = buildRagPrompt(hits);
    expect(prompt).toContain("[notes.md]");
    expect(prompt).not.toContain("[notes.md,");
  });
});

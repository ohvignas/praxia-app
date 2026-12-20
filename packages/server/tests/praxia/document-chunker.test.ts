import { describe, expect, it } from "vitest";

import { chunkDocument, blocksFromMarkdown } from "../../src/api/v1/praxia/cases/document-chunker.js";
import type { PraxiaDocumentBlock } from "../../src/api/v1/praxia/cases/document-model.js";

function makeBlock(overrides: Partial<PraxiaDocumentBlock> & { text: string }): PraxiaDocumentBlock {
  return {
    id: `block-${Math.random().toString(36).slice(2, 8)}`,
    documentId: "doc-1",
    pageNumber: null,
    kind: "paragraph",
    markdown: overrides.text,
    bbox: null,
    headingPath: [],
    ...overrides,
  };
}

describe("chunkDocument", () => {
  it("preserves headingPath from blocks", () => {
    const blocks: PraxiaDocumentBlock[] = [
      makeBlock({ kind: "heading", text: "Section A", headingPath: ["Section A"] }),
      makeBlock({ text: "Content under Section A.", headingPath: ["Section A"] }),
    ];

    const chunks = chunkDocument({
      documentId: "doc-1",
      caseId: "case-1",
      sourceRootName: "Root",
      sourceRelativePath: "file.md",
      blocks,
      sha256: "a".repeat(64),
    });

    expect(chunks.length).toBeGreaterThanOrEqual(1);
    expect(chunks[0]!.headingPath).toContain("Section A");
  });

  it("propagates page numbers", () => {
    const blocks: PraxiaDocumentBlock[] = [
      makeBlock({ text: "First page content.", pageNumber: 1 }),
      makeBlock({ text: "Second page content.", pageNumber: 2 }),
    ];

    const chunks = chunkDocument({
      documentId: "doc-2",
      caseId: "case-1",
      sourceRootName: "Root",
      sourceRelativePath: "doc.pdf",
      blocks,
      sha256: "b".repeat(64),
    });

    expect(chunks[0]!.pageStart).toBe(1);
  });

  it("respects token budget", () => {
    const longText = "mot ".repeat(2000);
    const blocks = [makeBlock({ text: longText })];

    const chunks = chunkDocument({
      documentId: "doc-3",
      caseId: "case-1",
      sourceRootName: "Root",
      sourceRelativePath: "long.md",
      blocks,
      sha256: "c".repeat(64),
    });

    for (const chunk of chunks) {
      expect(chunk.tokenEstimate).toBeLessThanOrEqual(1500);
    }
    expect(chunks.length).toBeGreaterThan(1);
  });

  it("keeps tables together when under budget", () => {
    const tableText = "| Col A | Col B |\n|-------|-------|\n| 1 | 2 |\n| 3 | 4 |";
    const blocks = [makeBlock({ kind: "table", text: tableText })];

    const chunks = chunkDocument({
      documentId: "doc-4",
      caseId: "case-1",
      sourceRootName: "Root",
      sourceRelativePath: "table.md",
      blocks,
      sha256: "d".repeat(64),
    });

    expect(chunks.length).toBe(1);
    expect(chunks[0]!.text).toContain("Col A");
    expect(chunks[0]!.text).toContain("Col B");
  });

  it("generates deterministic chunk IDs", () => {
    const blocks = [makeBlock({ text: "Hello world." })];
    const args = {
      documentId: "doc-5",
      caseId: "case-1",
      sourceRootName: "Root",
      sourceRelativePath: "hello.md",
      blocks,
      sha256: "e".repeat(64),
    };

    const run1 = chunkDocument(args);
    const run2 = chunkDocument(args);

    expect(run1[0]!.id).toBe(run2[0]!.id);
  });

  it("overlap reprend la FIN du chunk précédent, sur une frontière de mot, même hors paragraphe", () => {
    // kind "list" (pas un paragraphe) : l'ancienne version n'overlappait PAS du
    // tout sur ce cas, et quand elle le faisait elle reprenait le DÉBUT du bloc.
    const block1 = makeBlock({
      kind: "list",
      text: "HEADMARKER " + "filler ".repeat(520) + "TAILMARKER",
    });
    const block2 = makeBlock({ kind: "paragraph", text: "DEUXIEME bloc de contenu distinct." });

    const chunks = chunkDocument({
      documentId: "doc-overlap",
      caseId: "case-1",
      sourceRootName: "Root",
      sourceRelativePath: "ov.md",
      blocks: [block1, block2],
      sha256: "0".repeat(64),
    });

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    const second = chunks[1]!.text;
    // L'overlap = FIN du chunk précédent → contient TAILMARKER, pas HEADMARKER.
    expect(second).toContain("TAILMARKER");
    expect(second).not.toContain("HEADMARKER");
    // Le 2e bloc suit bien l'overlap.
    expect(second).toContain("DEUXIEME");
    // Frontière de mot : commence par un mot complet, pas un fragment.
    expect(second.startsWith("filler") || second.startsWith("TAILMARKER")).toBe(true);
  });

  it("never chunks empty text", () => {
    const blocks = [
      makeBlock({ text: "" }),
      makeBlock({ text: "   " }),
      makeBlock({ text: "\n\n" }),
    ];

    const chunks = chunkDocument({
      documentId: "doc-6",
      caseId: "case-1",
      sourceRootName: "Root",
      sourceRelativePath: "empty.md",
      blocks,
      sha256: "f".repeat(64),
    });

    expect(chunks.length).toBe(0);
  });
});

describe("blocksFromMarkdown", () => {
  it("parses headings and paragraphs", () => {
    const md = "# Title\n\nFirst paragraph.\n\n## Sub\n\nSecond paragraph.";
    const blocks = blocksFromMarkdown("doc-1", md);

    expect(blocks.filter((b) => b.kind === "heading").length).toBe(2);
    expect(blocks.filter((b) => b.kind === "paragraph").length).toBe(2);
    expect(blocks.find((b) => b.text === "Title")?.headingPath).toEqual(["Title"]);
    expect(blocks.find((b) => b.text === "Sub")?.headingPath).toEqual(["Title", "Sub"]);
  });

  it("parses tables", () => {
    const md = "# Data\n\n| A | B |\n|---|---|\n| 1 | 2 |";
    const blocks = blocksFromMarkdown("doc-2", md);

    const tables = blocks.filter((b) => b.kind === "table");
    expect(tables.length).toBe(1);
    expect(tables[0]!.text).toContain("| A | B |");
  });
});

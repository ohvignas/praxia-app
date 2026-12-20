import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  buildLegalSourceLabel as buildPublicLegalSourceLabel,
  findLegalLibraryDocument,
  getLegalLibraryDocumentIndexStats,
} from "../src/index.js";
import { buildLegalSourceLabel } from "../src/library-index.js";

let dir = "";

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = "";
});

describe("legal library index", () => {
  it("exports source labels from the public entrypoint", () => {
    expect(
      buildPublicLegalSourceLabel({
        jurisdictionId: "FR",
        sourceId: "dila-legi",
        sourceKind: "statute",
        codeTitle: "Code civil",
        articleNumber: "1103",
        decisionNumber: null,
      }),
    ).toBe("Code civil, art. 1103");
  });

  it("builds a stable article label", () => {
    expect(
      buildLegalSourceLabel({
        jurisdictionId: "FR",
        sourceId: "dila-legi",
        sourceKind: "statute",
        codeTitle: "Code civil",
        articleNumber: "1103",
        decisionNumber: null,
      }),
    ).toBe("Code civil, art. 1103");
  });

  it("builds a stable Judilibre decision label", () => {
    expect(
      buildLegalSourceLabel({
        jurisdictionId: "FR",
        sourceId: "judilibre",
        sourceKind: "case_law",
        codeTitle: null,
        articleNumber: null,
        decisionNumber: "22-12.345",
      }),
    ).toBe("Cour de cassation, decision 22-12.345");
  });

  it("finds documents through an index that refreshes when documents jsonl changes", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-library-index-"));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "documents.jsonl"), jsonl([documentRow("doc-1", "First text")]));

    expect(await getLegalLibraryDocumentIndexStats(dir)).toBeNull();
    await expect(
      findLegalLibraryDocument({ packDir: dir, documentId: "doc-1" }),
    ).resolves.toMatchObject({
      text: "First text",
    });
    await expect(getLegalLibraryDocumentIndexStats(dir)).resolves.toMatchObject({
      entryCount: 1,
    });

    await writeFile(join(dir, "documents.jsonl"), jsonl([documentRow("doc-1", "Updated text")]));

    await expect(getLegalLibraryDocumentIndexStats(dir)).resolves.toBeNull();
    await expect(
      findLegalLibraryDocument({ packDir: dir, documentId: "doc-1" }),
    ).resolves.toMatchObject({
      text: "Updated text",
    });
  });
});

function documentRow(id: string, text: string): unknown {
  return {
    id,
    jurisdictionId: "FR",
    sourceId: "legifrance",
    sourceKind: "statute",
    title: `Document ${id}`,
    citation: `Code civil, art. ${id}`,
    url: `https://www.legifrance.gouv.fr/codes/article_lc/${id}`,
    effectiveDate: "2016-10-01",
    updatedAt: "2026-05-20T00:00:00.000Z",
    codeTitle: "Code civil",
    articleNumber: id,
    decisionNumber: null,
    parentPath: ["Code civil"],
    metadata: {},
    text,
  };
}

function jsonl(rows: readonly unknown[]): string {
  return `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`;
}

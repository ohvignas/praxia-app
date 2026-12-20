import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { legalKnowledgeRoot } from "@praxia/legal-knowledge";
import {
  handleCreateLegalLibrarySelectionContext,
  handleGetLegalLibraryDocument,
  handleGetLegalLibraryStatus,
  handleGetLegalLibraryToc,
  handleSearchLegalLibrary,
} from "../../src/api/v1/praxia/legal-library/handlers.js";
import {
  LegalLibrarySearchQuery as LegalLibrarySearchQuerySchema,
  type LegalLibrarySelectionContextRequest,
} from "../../src/api/v1/praxia/legal-library/types.js";

let dir = "";

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = "";
});

describe("legal library handlers", () => {
  it("reports installed pack coverage and freshness", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-library-"));
    await writeLegalPack(dir);

    const result = await handleGetLegalLibraryStatus({
      dataRoot: dir,
      now: new Date("2026-05-22T18:00:00.000Z"),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.body.packs).toHaveLength(1);
      expect(JSON.stringify(result.body)).not.toContain(dir);
      const pack = result.body.packs[0];
      expect(pack).toBeDefined();
      if (pack === undefined) throw new Error("expected legal library status pack");
      expect(pack).toMatchObject({
        jurisdiction_id: "FR",
        installed: true,
        stale: true,
        coverage: {
          label: "France - Légifrance open data LEGI",
          sourceKinds: ["statute"],
        },
        freshness: {
          status: "stale",
          sourceId: "dila-legifrance-open-data",
        },
      });
      expect(pack.pack).toMatchObject({
        packId: "fr-official",
        jurisdictionId: "FR",
        version: "2026.05.21",
      });
      expect(pack.pack).not.toHaveProperty("activeDir");
    }
  });

  it("returns TOC rows from the installed pack only", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-library-"));
    await writeLegalPack(dir);

    const result = await handleGetLegalLibraryToc({ dataRoot: dir, jurisdictionId: "FR" });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.body.data.map((entry) => entry.source_id)).toEqual(["legifrance"]);
      expect(result.body.data[0]).toMatchObject({
        id: "code-civil",
        title: "Code civil",
        path: ["Code civil"],
      });
    }
  });

  it("returns document article text and citation", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-library-"));
    await writeLegalPack(dir);

    const result = await handleGetLegalLibraryDocument({
      dataRoot: dir,
      jurisdictionId: "FR",
      documentId: "LEGIARTI000032040772",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(JSON.stringify(result.body)).not.toContain("must-not-leak");
      expect(result.body.document).toMatchObject({
        id: "LEGIARTI000032040772",
        citation: "Code civil, art. 1103",
        text: "Les contrats legalement formes tiennent lieu de loi a ceux qui les ont faits.",
      });
    }
  });

  it("searches the installed legal library with filters", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-library-"));
    await writeLegalPack(dir);

    const result = await handleSearchLegalLibrary({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "contrat",
      filters: { sourceKinds: ["case_law"] },
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.body.data).toEqual([]);
  });

  it("rejects invalid search date filters instead of throwing", async () => {
    expect(
      LegalLibrarySearchQuerySchema.safeParse({ q: "contrat", from_date: "bad" }).success,
    ).toBe(false);
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-library-"));
    await writeLegalPack(dir);

    const result = await handleSearchLegalLibrary({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "contrat",
      filters: { fromDate: "bad" },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(400);
      expect(result.body.error).toMatchObject({
        type: "invalid_request_error",
      });
    }
  });

  it("rejects selection context for document IDs outside the installed pack", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-library-"));
    await writeLegalPack(dir);

    const result = await handleCreateLegalLibrarySelectionContext({
      dataRoot: dir,
      jurisdictionId: "FR",
      request: { document_id: "missing-document", selected_text: "contrat" },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.body.error).toMatchObject({
        type: "not_found",
        message: "legal document not found",
      });
    }
  });

  it("rejects selection context without selected text", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-library-"));
    await writeLegalPack(dir);

    const result = await handleCreateLegalLibrarySelectionContext({
      dataRoot: dir,
      jurisdictionId: "FR",
      request: {
        document_id: "LEGIARTI000032040772",
      } as unknown as LegalLibrarySelectionContextRequest,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(400);
      expect(result.body.error).toMatchObject({
        type: "invalid_request_error",
      });
    }
  });
});

async function writeLegalPack(dataRoot: string): Promise<void> {
  const packDir = join(legalKnowledgeRoot(dataRoot), "active", "FR");
  await mkdir(packDir, { recursive: true });
  const manifest = {
    packId: "fr-official",
    jurisdictionId: "FR",
    version: "2026.05.21",
    generatedAt: "2026-05-20T00:00:00.000Z",
    minAppVersion: "0.1.0",
    coverage: {
      label: "France - Légifrance open data LEGI",
      canonicalNotice: "Verifier la source officielle avant tout acte.",
      jurisdictions: ["FR"],
      sourceKinds: ["statute"],
    },
    sourceSnapshot: [
      {
        sourceId: "dila-legifrance-open-data",
        checkedAt: "2026-05-20T00:00:00.000Z",
        upstreamVersion: "LEGI_20260519-213511.tar.gz",
      },
    ],
    artifacts: [
      { path: "toc.jsonl", sha256: "a".repeat(64), bytes: 0, role: "toc" },
      { path: "documents.jsonl", sha256: "b".repeat(64), bytes: 0, role: "documents" },
      { path: "chunks.jsonl", sha256: "c".repeat(64), bytes: 0, role: "index" },
    ],
  };
  await writeFile(join(packDir, "manifest.json"), JSON.stringify(manifest));
  await writeFile(
    join(packDir, "install-record.json"),
    JSON.stringify({
      packId: "fr-official",
      jurisdictionId: "FR",
      version: "2026.05.21",
      activeDir: packDir,
      installedAt: "2026-05-20T00:00:00.000Z",
      previousVersion: null,
    }),
  );
  await writeFile(
    join(packDir, "toc.jsonl"),
    jsonl([
      {
        id: "code-civil",
        jurisdictionId: "FR",
        sourceId: "legifrance",
        sourceKind: "statute",
        title: "Code civil",
        path: ["Code civil"],
        parentPath: [],
        depth: 0,
      },
    ]),
  );
  const document = {
    id: "LEGIARTI000032040772",
    jurisdictionId: "FR",
    sourceId: "legifrance",
    sourceKind: "statute",
    title: "Code civil - Article 1103",
    citation: "Code civil, art. 1103",
    url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
    effectiveDate: "2016-10-01",
    updatedAt: "2026-05-20T00:00:00.000Z",
    codeTitle: "Code civil",
    articleNumber: "1103",
    decisionNumber: null,
    parentPath: ["Code civil"],
    metadata: { pisteSecret: "must-not-leak" },
    text: "Les contrats legalement formes tiennent lieu de loi a ceux qui les ont faits.",
  };
  await writeFile(join(packDir, "documents.jsonl"), jsonl([document]));
  await writeFile(join(packDir, "chunks.jsonl"), jsonl([{ ...document, documentId: document.id }]));
}

function jsonl(rows: readonly unknown[]): string {
  return `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`;
}

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { buildLegalToolContext, type LegalSourceKind } from "../src/index.js";

let dir = "";

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = "";
});

describe("legal tool context", () => {
  it("injects local legal search hits for a France case question", async () => {
    const packDir = await writePack({ chunks: [civilArticle()] });

    const context = await buildLegalToolContext({
      packDir,
      jurisdictionId: "FR",
      query: "force obligatoire contrat",
      limit: 3,
    });

    expect(context.startsWith(REQUIRED_PROMPT_PREFIX)).toBe(true);
    expect(context).toContain("[Code civil, art. 1103]");
    expect(context).toContain("Les contrats legalement formes tiennent lieu de loi");
    expect(context).toContain(
      "Source officielle: https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
    );
  });

  it("returns no fake context when the installed coverage has no matching hit", async () => {
    const packDir = await writePack({ chunks: [civilArticle()] });

    const context = await buildLegalToolContext({
      packDir,
      jurisdictionId: "FR",
      query: "immigration canadienne permis travail",
      limit: 3,
    });

    expect(context).toBe("");
  });

  it("includes selected passage quote with its citation", async () => {
    const selectedText =
      "Les contrats legalement formes tiennent lieu de loi a ceux qui les ont faits.";
    const packDir = await writePack({
      documents: [civilDocument({ text: `Avant. ${selectedText} Apres.` })],
    });

    const context = await buildLegalToolContext({
      packDir,
      jurisdictionId: "FR",
      query: "explique ce passage",
      selectedPassage: { documentId: "fr-code-civil-1103", text: selectedText },
      limit: 3,
    });

    expect(context).toContain("Passage selectionne:");
    expect(context).toContain(selectedText);
    expect(context).toContain("[Code civil, art. 1103]");
    expect(context).toContain(
      "Source officielle: https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
    );
  });

  it("includes coverage label and freshness state from the local manifest", async () => {
    const packDir = await writePack({ chunks: [civilArticle()], manifest: true });

    const context = await buildLegalToolContext({
      packDir,
      jurisdictionId: "FR",
      query: "force obligatoire contrat",
      limit: 3,
    });

    expect(context).toContain(
      "Couverture installee: France - Code civil et decisions Cour de cassation selectionnees",
    );
    expect(context).toContain("Fraicheur: fresh");
    expect(context).toContain("source snapshot is inside daily freshness window");
  });

  it("rejects a selected passage that is absent from the local document", async () => {
    const packDir = await writePack({ documents: [civilDocument()] });

    await expect(
      buildLegalToolContext({
        packDir,
        jurisdictionId: "FR",
        query: "explique ce passage",
        selectedPassage: {
          documentId: "fr-code-civil-1103",
          text: "Texte absent du document installe.",
        },
        limit: 3,
      }),
    ).rejects.toThrow("selected passage was not found in local legal document");
  });
});

const REQUIRED_PROMPT_PREFIX = [
  "Outil Praxia utilise: searchLegalLibrary.",
  "Base juridique locale installee. Utiliser ces extraits uniquement s'ils sont pertinents.",
  "Citation obligatoire: citation + source officielle.",
  "Si la base installee ne couvre pas la question, le dire clairement.",
].join("\n");

interface TestChunk {
  readonly id: string;
  readonly documentId: string;
  readonly title: string;
  readonly sourceId: string;
  readonly sourceKind: LegalSourceKind;
  readonly jurisdictionId: "FR";
  readonly citation: string;
  readonly url: string;
  readonly codeTitle: string | null;
  readonly effectiveDate: string | null;
  readonly articleNumber: string | null;
  readonly decisionNumber: string | null;
  readonly text: string;
}

async function writePack(input: {
  chunks?: readonly TestChunk[];
  documents?: readonly unknown[];
  manifest?: boolean;
}): Promise<string> {
  dir = await mkdtemp(join(tmpdir(), "praxia-legal-tool-"));
  await mkdir(dir, { recursive: true });
  if (input.chunks !== undefined) await writeFile(join(dir, "chunks.jsonl"), jsonl(input.chunks));
  if (input.documents !== undefined)
    await writeFile(join(dir, "documents.jsonl"), jsonl(input.documents));
  if (input.manifest === true)
    await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest(), null, 2));
  return dir;
}

function civilArticle(overrides: Partial<TestChunk> = {}): TestChunk {
  return {
    id: "fr-code-civil-1103-0001",
    documentId: "fr-code-civil-1103",
    title: "Code civil - Article 1103",
    sourceId: "dila-legifrance-open-data",
    sourceKind: "statute",
    jurisdictionId: "FR",
    citation: "Code civil, art. 1103",
    url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
    codeTitle: "Code civil",
    effectiveDate: "2016-10-01",
    articleNumber: "1103",
    decisionNumber: null,
    text: "Les contrats legalement formes tiennent lieu de loi a ceux qui les ont faits.",
    ...overrides,
  };
}

function civilDocument(overrides: Partial<ReturnType<typeof civilArticle>> = {}): unknown {
  return {
    ...civilArticle(),
    id: "fr-code-civil-1103",
    updatedAt: "2026-05-20T00:00:00.000Z",
    parentPath: ["Code civil"],
    metadata: {},
    ...overrides,
  };
}

function manifest(): unknown {
  return {
    packId: "praxia-legal-fr",
    jurisdictionId: "FR",
    version: "2026.05.23",
    generatedAt: "2026-05-23T00:00:00.000Z",
    minAppVersion: "1.0.0",
    coverage: {
      label: "France - Code civil et decisions Cour de cassation selectionnees",
      canonicalNotice: "Verifier la version officielle avant depot.",
      jurisdictions: ["FR"],
      sourceKinds: ["statute", "case_law"],
    },
    sourceSnapshot: [
      {
        sourceId: "dila-legifrance-open-data",
        checkedAt: "2999-01-01T00:00:00.000Z",
        upstreamVersion: "2026-05-23",
      },
    ],
    artifacts: [
      {
        path: "chunks.jsonl",
        sha256: "0".repeat(64),
        bytes: 1,
        role: "index",
      },
    ],
  };
}

function jsonl(rows: readonly unknown[]): string {
  return `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`;
}

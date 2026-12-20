import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createCaseDocumentEvidence } from "../../src/api/v1/praxia/cases/document-evidence.js";
import { importCaseDocuments } from "../../src/api/v1/praxia/cases/documents.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

// Case search indexes are encrypted at rest with PRAXIA_DB_KEY (32-byte hex).
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "praxia-case-evidence-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { force: true, recursive: true })));
});

describe("case document evidence", () => {
  it("builds a sourced local context from normalized Markdown", async () => {
    const dataDir = await tempDir();
    const sourceRoot = await tempDir();
    await mkdir(join(sourceRoot, "Client A", "Fiscal", "2025"), { recursive: true });
    await mkdir(join(sourceRoot, "Client A", "Contrats"), { recursive: true });
    await writeFile(
      join(sourceRoot, "Client A", "Fiscal", "2025", "avis.txt"),
      "Avis d'impôt 2025\nSomme qu'il vous reste à payer : 1 196,00 €\nDate limite : 15 septembre 2025",
      "utf8",
    );
    await writeFile(
      join(sourceRoot, "Client A", "Contrats", "contrat.txt"),
      "Contrat de prestation sans information fiscale.",
      "utf8",
    );

    await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [join(sourceRoot, "Client A")],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const { context } = await createCaseDocumentEvidence({ dataDir }).buildContext({
      caseId: SAMPLE_CASE.id,
      question: "Combien reste-t-il à payer sur l'impôt 2025 ?",
      limit: 2,
    });

    expect(context).toContain("Outil Praxia utilise: searchCaseDocuments");
    expect(context).toContain("Client A/Fiscal/2025/avis.txt");
    expect(context).toContain("1 196,00 €");
    expect(context).not.toContain("Contrat de prestation");
  });

  it("renvoie les trois faits d'un chunk « pour les faits suivants : 1. … 2. … 3. … » (extrait non tronqué à 32 jetons)", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "lettre-licenciement.txt");
    await writeFile(
      sourcePath,
      "Lettre de licenciement pour faute grave adressée à M. Durand. " +
        "Nous vous notifions votre licenciement pour faute grave, pour les faits suivants : " +
        "1. Le 8 septembre 2026, vous avez quitté votre poste sans autorisation. " +
        "2. Vous ne vous êtes pas présenté à votre poste le 15 septembre. " +
        "3. Vous avez tenu des propos injurieux envers un collègue le 17 septembre. " +
        "Ces faits rendent impossible votre maintien dans l'entreprise.",
      "utf8",
    );
    await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const hits = await createCaseDocumentEvidence({ dataDir }).retrieve({
      caseId: SAMPLE_CASE.id,
      question: "faits reprochés licenciement",
      limit: 5,
    });
    const text = hits.map((h) => h.snippet).join("\n");

    expect(text).toContain("1. Le 8 septembre 2026");
    expect(text).toContain("15 septembre");
    expect(text).toContain("17 septembre");
  });

  it("returns an empty context when no local document matches the question", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "piece.txt");
    await writeFile(sourcePath, "Déclaration fiscale sans élément sur un bail commercial.", "utf8");
    await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    await expect(
      createCaseDocumentEvidence({ dataDir }).buildContext({
        caseId: SAMPLE_CASE.id,
        question: "Quelle clause de non-concurrence est prévue ?",
        limit: 3,
      }),
    ).resolves.toEqual({ context: "", sources: [] });
  });

  it("ignores manifest entries whose normalized path escapes case storage", async () => {
    const dataDir = await tempDir();
    const manifestDir = join(dataDir, "case-documents", SAMPLE_CASE.id);
    await mkdir(manifestDir, { recursive: true });
    const outsidePath = join(await tempDir(), "outside.md");
    await writeFile(outsidePath, "Somme qu'il vous reste à payer : 9 999,00 €", "utf8");
    await writeFile(
      join(manifestDir, "manifest.json"),
      JSON.stringify({
        documents: [
          {
            id: "a".repeat(64),
            caseId: SAMPLE_CASE.id,
            originalName: "outside.md",
            sourcePath: outsidePath,
            sourceRootName: "Unsafe",
            sourceRelativePath: "outside.md",
            storedPath: join(dataDir, "case-documents", SAMPLE_CASE.id, "originals", "unsafe.md"),
            anythingLocation: "custom-documents/outside.json",
            sizeBytes: 12,
            sha256: "a".repeat(64),
            status: "indexed",
            createdAt: new Date().toISOString(),
            normalizedPath: outsidePath,
            normalizationEngine: "text-direct",
            metadataPath: null,
          },
        ],
      }),
      "utf8",
    );

    await expect(
      createCaseDocumentEvidence({ dataDir }).buildContext({
        caseId: SAMPLE_CASE.id,
        question: "Combien reste-t-il à payer ?",
        limit: 3,
      }),
    ).resolves.toEqual({ context: "", sources: [] });
  });
});

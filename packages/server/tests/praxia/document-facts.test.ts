import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { createCaseDocumentFacts } from "../../src/api/v1/praxia/cases/document-facts.js";
import { writeEncryptedTextFile } from "../../src/api/v1/praxia/cases/file-crypto.js";

// Normalized markdown is encrypted at rest with PRAXIA_DB_KEY (32-byte hex).
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const SHA_256 = "a".repeat(64);

function manifestEntry(input: {
  dataDir: string;
  caseId: string;
  originalName: string;
  anythingLocation: string;
  normalizedPath?: string | null;
}) {
  return {
    id: SHA_256,
    caseId: input.caseId,
    originalName: input.originalName,
    sourcePath: join(input.dataDir, "source", input.originalName),
    sourceRootName: "source",
    sourceRelativePath: input.originalName,
    storedPath: join(input.dataDir, "case-documents", input.caseId, "originals", "source", SHA_256, input.originalName),
    anythingLocation: input.anythingLocation,
    normalizedPath: input.normalizedPath,
    normalizationEngine: input.normalizedPath ? "test-normalizer" : null,
    metadataPath: input.normalizedPath
      ? join(input.dataDir, "case-documents", input.caseId, "normalized", SHA_256, "metadata.json")
      : null,
    sizeBytes: 1024,
    sha256: SHA_256,
    status: "indexed",
    createdAt: "2026-05-20T10:00:00.000Z",
  };
}

describe("case document facts", () => {
  it("prefers normalized markdown when answering fiscal amount questions", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "praxia-document-facts-"));
    const caseId = "case-a";
    const documentLocation = "custom-documents/avis.json";
    const normalizedPath = join(dataDir, "case-documents", caseId, "normalized", "avis.md");
    await mkdir(join(dataDir, "case-documents", caseId, "normalized"), { recursive: true });
    await mkdir(join(dataDir, "server", "storage", "documents", "custom-documents"), { recursive: true });
    await writeFile(
      join(dataDir, "case-documents", caseId, "manifest.json"),
      JSON.stringify({
        documents: [
          manifestEntry({
            dataDir,
            caseId,
            originalName: "Avis.pdf",
            anythingLocation: documentLocation,
            normalizedPath,
          }),
        ],
      }),
      "utf8",
    );
    await writeFile(
      join(dataDir, "server", "storage", "documents", documentLocation),
      JSON.stringify({
        pageContent: "Somme qu'il vous reste à payer\n999,00 €",
      }),
      "utf8",
    );
    await writeFile(normalizedPath, "# Avis\n\nSomme qu'il vous reste à payer\n\n1 196,00 €\n", "utf8");

    const facts = createCaseDocumentFacts({ dataDir });
    const answer = await facts.answerQuestion({ caseId, question: "Combien il reste à payer en impôt 2025 ?" });

    expect(answer).toContain("1 196,00 €");
    expect(answer).toContain("Somme qu'il vous reste à payer");
  });

  it("decrypts ENCRYPTED normalized markdown for fact extraction (regression: was read raw)", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "praxia-document-facts-"));
    const caseId = "case-a";
    const documentLocation = "custom-documents/avis.json";
    const normalizedPath = join(dataDir, "case-documents", caseId, "normalized", "avis.md");
    await mkdir(join(dataDir, "case-documents", caseId, "normalized"), { recursive: true });
    await mkdir(join(dataDir, "server", "storage", "documents", "custom-documents"), { recursive: true });
    await writeFile(
      join(dataDir, "case-documents", caseId, "manifest.json"),
      JSON.stringify({
        documents: [
          manifestEntry({ dataDir, caseId, originalName: "Avis.pdf", anythingLocation: documentLocation, normalizedPath }),
        ],
      }),
      "utf8",
    );
    await writeFile(
      join(dataDir, "server", "storage", "documents", documentLocation),
      JSON.stringify({ pageContent: "ignored" }),
      "utf8",
    );
    // The real converter writes the normalized markdown ENCRYPTED at rest.
    await writeEncryptedTextFile(normalizedPath, "# Avis\n\nSomme qu'il vous reste à payer\n\n1 196,00 €\n");

    const facts = createCaseDocumentFacts({ dataDir });
    const answer = await facts.answerQuestion({ caseId, question: "Combien il reste à payer en impôt 2025 ?" });

    expect(answer).toContain("1 196,00 €");
  });

  it("falls back to AnythingLLM JSON when normalized markdown is missing", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "praxia-document-facts-"));
    const caseId = "case-a";
    const documentLocation = "custom-documents/avis.json";
    const normalizedPath = join(dataDir, "case-documents", caseId, "normalized", "missing.md");
    await mkdir(join(dataDir, "case-documents", caseId), { recursive: true });
    await mkdir(join(dataDir, "server", "storage", "documents", "custom-documents"), { recursive: true });
    await writeFile(
      join(dataDir, "case-documents", caseId, "manifest.json"),
      JSON.stringify({
        documents: [
          manifestEntry({
            dataDir,
            caseId,
            originalName: "Avis.pdf",
            anythingLocation: documentLocation,
            normalizedPath,
          }),
        ],
      }),
      "utf8",
    );
    await writeFile(
      join(dataDir, "server", "storage", "documents", documentLocation),
      JSON.stringify({
        pageContent: "Somme qu'il vous reste à payer\n1 196,00 €",
      }),
      "utf8",
    );

    const facts = createCaseDocumentFacts({ dataDir });
    const answer = await facts.answerQuestion({ caseId, question: "Combien il reste à payer en impôt 2025 ?" });

    expect(answer).toContain("1 196,00 €");
    expect(answer).toContain("Somme qu'il vous reste à payer");
  });

  it("answers French tax payment questions from explicit document labels", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "praxia-document-facts-"));
    const caseId = "case-a";
    const documentLocation = "custom-documents/impot.json";
    await mkdir(join(dataDir, "case-documents", caseId), { recursive: true });
    await mkdir(join(dataDir, "server", "storage", "documents", "custom-documents"), { recursive: true });
    await writeFile(
      join(dataDir, "case-documents", caseId, "manifest.json"),
      JSON.stringify({
        documents: [
          manifestEntry({
            dataDir,
            caseId,
            originalName: "Impot 2025.pdf",
            anythingLocation: documentLocation,
          }),
        ],
      }),
      "utf8",
    );
    await writeFile(
      join(dataDir, "server", "storage", "documents", documentLocation),
      JSON.stringify({
        pageContent: [
          "Somme qu'il vous reste à payer",
          "1 196,00 €",
          "Impôt sur le revenu 2025 dû 53:",
          "1700",
          "Acomptes prélevés en 2025 sur votre compte bancaire : - 504",
          "Solde d'impôt sur les revenus 2025 : 1196",
        ].join("\n"),
      }),
      "utf8",
    );

    const facts = createCaseDocumentFacts({ dataDir });

    await expect(
      facts.answerQuestion({
        caseId,
        question: "Combien j'ai payé d'impôt en 2025 ?",
      }),
    ).resolves.toContain("Somme qu'il vous reste à payer » : 1 196,00 €");
  });

  it("does not use a manifest with a tampered normalized path outside case storage", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "praxia-document-facts-"));
    const caseId = "case-a";
    const documentLocation = "custom-documents/avis.json";
    const outsidePath = join(dataDir, "outside.md");
    await mkdir(join(dataDir, "case-documents", caseId), { recursive: true });
    await mkdir(join(dataDir, "server", "storage", "documents", "custom-documents"), { recursive: true });
    await writeFile(
      join(dataDir, "case-documents", caseId, "manifest.json"),
      JSON.stringify({
        documents: [
          manifestEntry({
            dataDir,
            caseId,
            originalName: "Avis.pdf",
            anythingLocation: documentLocation,
            normalizedPath: outsidePath,
          }),
        ],
      }),
      "utf8",
    );
    await writeFile(outsidePath, "Somme qu'il vous reste à payer\n8 888,00 €", "utf8");
    await writeFile(
      join(dataDir, "server", "storage", "documents", documentLocation),
      JSON.stringify({
        pageContent: "Somme qu'il vous reste à payer\n42,00 €",
      }),
      "utf8",
    );

    const facts = createCaseDocumentFacts({ dataDir });
    const answer = await facts.answerQuestion({ caseId, question: "Combien il reste à payer en impôt 2025 ?" });

    expect(answer).toBeNull();
  });
});

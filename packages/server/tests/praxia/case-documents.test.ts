import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  getCaseDocumentContent,
  importCaseDocuments,
  importCaseDocumentsAsync,
  listCaseDocuments,
  removeCaseDocument,
  resolveCaseDocumentOriginal,
  retryCaseDocument,
} from "../../src/api/v1/praxia/cases/documents.js";
import type { normalizeDocument as defaultNormalizeDocument } from "../../src/api/v1/praxia/cases/document-normalizer.js";
import {
  decryptIfNeeded,
  isEncryptedFile,
  readTextFileMaybeEncrypted,
} from "../../src/api/v1/praxia/cases/file-crypto.js";
import { readCaseDocumentManifest, repairNormalizedPaths, updateCaseDocumentManifest } from "../../src/api/v1/praxia/cases/manifest.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

// Case search indexes are encrypted at rest with PRAXIA_DB_KEY (32-byte hex).
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "praxia-case-documents-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.restoreAllMocks();
  const { rm } = await import("node:fs/promises");
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { force: true, recursive: true })));
});

describe("case document service", () => {
  it("rejects missing case", async () => {
    const ctx = makePraxiaCtx();
    const dataDir = await tempDir();
    ctx.cases.get.mockResolvedValueOnce(null);

    await expect(
      importCaseDocuments({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        sourcePaths: [join(dataDir, "missing.txt")],
        dataDir,
        cases: ctx.cases,
      }),
    ).rejects.toThrow("case not found");
  });

  it("imports .txt fixture, copies it, normalizes markdown, and writes manifest metadata", async () => {
    const dataDir = await tempDir();
    const sourceDir = await tempDir();
    const sourcePath = join(sourceDir, "piece.txt");
    await writeFile(sourcePath, "Contrat de service Praxia", "utf8");

    const result = await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      case_id: SAMPLE_CASE.id,
      name: "piece.txt",
      size_bytes: Buffer.byteLength("Contrat de service Praxia"),
      status: "indexed",
    });
    expect(result.data[0]?.sha256).toMatch(/^[a-f0-9]{64}$/);

    // E5: the manifest is encrypted at rest (leaks document filenames + the
    // lawyer's local source paths otherwise — secret professionnel).
    expect(
      isEncryptedFile(await readFile(join(dataDir, "case-documents", SAMPLE_CASE.id, "manifest.json"))),
    ).toBe(true);

    const manifest = JSON.parse(
      decryptIfNeeded(await readFile(join(dataDir, "case-documents", SAMPLE_CASE.id, "manifest.json"))).toString("utf8"),
    ) as {
      documents: Array<{
        id: string;
        caseId: string;
        originalName: string;
        sourcePath: string;
        storedPath: string;
        anythingLocation: string | null;
        sizeBytes: number;
        sha256: string;
        status: string;
        createdAt: string;
        normalizedPath: string;
        normalizationEngine: string;
        metadataPath: string | null;
      }>;
    };
    const normalizedPath = manifest.documents[0]?.normalizedPath ?? "";
    expect(normalizedPath).toContain(join("case-documents", SAMPLE_CASE.id, "normalized"));
    await expect(readTextFileMaybeEncrypted(normalizedPath)).resolves.toBe("# piece.txt\n\nContrat de service Praxia\n");
    expect(manifest.documents[0]).toMatchObject({
      id: result.data[0]?.id,
      caseId: SAMPLE_CASE.id,
      originalName: "piece.txt",
      sourcePath,
      storedPath: expect.stringContaining(join("case-documents", SAMPLE_CASE.id, "originals")) as string,
      anythingLocation: null,
      sizeBytes: Buffer.byteLength("Contrat de service Praxia"),
      sha256: result.data[0]?.sha256,
      status: "indexed",
      normalizedPath,
      normalizationEngine: "text-direct",
      metadataPath: null,
    });
    // E3: the original upload is encrypted at rest (secret professionnel) —
    // ciphertext on disk, decrypts back to the exact source bytes.
    const storedBytes = await readFile(manifest.documents[0]?.storedPath ?? "");
    expect(isEncryptedFile(storedBytes)).toBe(true);
    expect(decryptIfNeeded(storedBytes).toString("utf8")).toBe("Contrat de service Praxia");
    expect(new Date(manifest.documents[0]?.createdAt ?? "").toString()).not.toBe("Invalid Date");
  });

  it("logs document_upload with case_file_id after a successful import", async () => {
    const dataDir = await tempDir();
    const sourceDir = await tempDir();
    const sourcePath = join(sourceDir, "piece.txt");
    await writeFile(sourcePath, "Contrat de service Praxia", "utf8");
    const ctx = makePraxiaCtx();

    await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: ctx.cases,
      audit: ctx.audit,
      userId: 1,
    });

    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action_type: "document_upload",
        case_file_id: SAMPLE_CASE.id,
        user_id: 1,
        status: "success",
      }),
    );
  });

  it("preserves selected folder hierarchy in manifest and response", async () => {
    const dataDir = await tempDir();
    const sourceRoot = await tempDir();
    await mkdir(join(sourceRoot, "Client A", "Fiscal", "2025"), { recursive: true });
    const avisPath = join(sourceRoot, "Client A", "Fiscal", "2025", "avis.txt");
    await writeFile(avisPath, "Somme qu'il vous reste à payer\n1 196,00 €", "utf8");

    const result = await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [join(sourceRoot, "Client A")],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      name: "avis.txt",
      source_root_name: "Client A",
      source_relative_path: join("Fiscal", "2025", "avis.txt"),
    });

    const manifest = JSON.parse(
      decryptIfNeeded(await readFile(join(dataDir, "case-documents", SAMPLE_CASE.id, "manifest.json"))).toString("utf8"),
    ) as {
      documents: Array<{
        sourceRootName: string;
        sourceRelativePath: string;
        storedPath: string;
        sha256: string;
      }>;
    };

    expect(manifest.documents[0]?.sourceRootName).toBe("Client A");
    expect(manifest.documents[0]?.sourceRelativePath).toBe(join("Fiscal", "2025", "avis.txt"));
    expect(manifest.documents[0]?.storedPath).toContain(
      join(
        "case-documents",
        SAMPLE_CASE.id,
        "originals",
        "Client A",
        manifest.documents[0]?.sha256 ?? "",
        "Fiscal",
        "2025",
        "avis.txt",
      ),
    );
  });

  it("normalizes the original file to markdown stored under normalized", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "avis.txt");
    await writeFile(sourcePath, "Somme qu'il vous reste à payer\n1 196,00 €\n", "utf8");

    const result = await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const normalizedPath = result.data[0]?.normalized_path ?? "";
    expect(normalizedPath).toContain(join("case-documents", SAMPLE_CASE.id, "normalized"));
    expect(normalizedPath.endsWith(".md")).toBe(true);
    expect(result.data[0]).toMatchObject({
      normalization_engine: "text-direct",
    });
  });

  it("keeps stored files inside originals when the selected absolute path contains parent traversal", async () => {
    const dataDir = await tempDir();
    const sourceRoot = await tempDir();
    await mkdir(join(sourceRoot, "Client A"), { recursive: true });
    await writeFile(join(sourceRoot, "Client A", "piece.txt"), "Traversal safe", "utf8");
    const selectedPath = `${join(sourceRoot, "Client A")}/..`;

    await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [selectedPath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const manifest = JSON.parse(
      decryptIfNeeded(await readFile(join(dataDir, "case-documents", SAMPLE_CASE.id, "manifest.json"))).toString("utf8"),
    ) as {
      documents: Array<{
        storedPath: string;
      }>;
    };
    const storedPath = manifest.documents[0]?.storedPath ?? "";
    const originals = join(dataDir, "case-documents", SAMPLE_CASE.id, "originals");
    const storedRelativePath = relative(resolve(originals), resolve(storedPath));

    expect(storedRelativePath).not.toBe("");
    expect(storedRelativePath.startsWith("..")).toBe(false);
    expect(storedRelativePath).not.toContain(`originals${"/"}..`);
    expect(decryptIfNeeded(await readFile(storedPath)).toString("utf8")).toBe("Traversal safe");
  });

  it("keeps same-basename individual file imports distinct and deletion scoped to one document", async () => {
    const dataDir = await tempDir();
    const firstDir = await tempDir();
    const secondDir = await tempDir();
    const firstPath = join(firstDir, "piece.txt");
    const secondPath = join(secondDir, "piece.txt");
    await writeFile(firstPath, "Premier contenu", "utf8");
    await writeFile(secondPath, "Second contenu", "utf8");

    const imported = await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [firstPath, secondPath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    expect(imported.data).toHaveLength(2);
    expect(imported.data).toEqual([
      expect.objectContaining({
        source_root_name: basename(firstPath),
        source_relative_path: basename(firstPath),
      }),
      expect.objectContaining({
        source_root_name: basename(secondPath),
        source_relative_path: basename(secondPath),
      }),
    ]);

    const manifest = JSON.parse(
      decryptIfNeeded(await readFile(join(dataDir, "case-documents", SAMPLE_CASE.id, "manifest.json"))).toString("utf8"),
    ) as {
      documents: Array<{
        id: string;
        storedPath: string;
      }>;
    };
    const [firstDocument, secondDocument] = manifest.documents;
    expect(firstDocument?.storedPath).toBeDefined();
    expect(secondDocument?.storedPath).toBeDefined();
    expect(firstDocument?.storedPath).not.toBe(secondDocument?.storedPath);
    expect(decryptIfNeeded(await readFile(firstDocument?.storedPath ?? "")).toString("utf8")).toBe("Premier contenu");
    expect(decryptIfNeeded(await readFile(secondDocument?.storedPath ?? "")).toString("utf8")).toBe("Second contenu");

    await removeCaseDocument({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      documentId: firstDocument?.id ?? "",
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    await expect(stat(firstDocument?.storedPath ?? "")).rejects.toThrow();
    expect(decryptIfNeeded(await readFile(secondDocument?.storedPath ?? "")).toString("utf8")).toBe("Second contenu");
  });

  it("removes a local (bge-m3) document purely from local files", async () => {
    const dataDir = await tempDir();
    const sourceDir = await tempDir();
    const sourcePath = join(sourceDir, "locale.txt");
    await writeFile(sourcePath, "Document local", "utf8");

    const imported = await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const manifestPath = join(dataDir, "case-documents", SAMPLE_CASE.id, "manifest.json");
    const manifest = JSON.parse(decryptIfNeeded(await readFile(manifestPath)).toString("utf8")) as {
      documents: Array<{ id: string; storedPath: string; anythingLocation: string | null }>;
    };
    const doc = manifest.documents[0]!;
    expect(doc.anythingLocation).toBeNull();

    await expect(
      removeCaseDocument({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        documentId: imported.data[0]?.id ?? "",
        dataDir,
        cases: makePraxiaCtx().cases,
      }),
    ).resolves.toEqual({ removed: true });

    await expect(stat(doc.storedPath)).rejects.toThrow();
  });

  it("lists manifest entries", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "piece.txt");
    await writeFile(sourcePath, "Liste", "utf8");

    await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const listed = await listCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    expect(listed.data).toEqual([
      expect.objectContaining({
        case_id: SAMPLE_CASE.id,
        name: "piece.txt",
        status: "indexed",
      }),
    ]);
  });

  it("returns the real normalized markdown content for an imported document", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "contrat.txt");
    await writeFile(sourcePath, "Clause de confidentialité", "utf8");

    const imported = await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const content = await getCaseDocumentContent({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      documentId: imported.data[0]?.id ?? "",
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    expect(content.format).toBe("markdown");
    expect(content.truncated).toBe(false);
    // Real normalized markdown produced by the text-direct engine.
    expect(content.content).toBe("# contrat.txt\n\nClause de confidentialité\n");
  });

  it("resolves the ORIGINAL for download as decrypted plaintext bytes (E3)", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "contrat.txt");
    await writeFile(sourcePath, "Pièce confidentielle", "utf8");

    const imported = await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const original = await resolveCaseDocumentOriginal({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      documentId: imported.data[0]?.id ?? "",
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    expect(original.name).toBe("contrat.txt");
    expect(original.contentType).toBe("text/plain; charset=utf-8");
    expect(original.bytes.toString("utf8")).toBe("Pièce confidentielle");
  });

  it("stocke l'original et le sidecar normalisé chiffrés (contenu illisible sur disque)", async () => {
    const dataDir = await tempDir();
    const sourceDir = await tempDir();
    const sourcePath = join(sourceDir, "secret.txt");
    await writeFile(sourcePath, "PIECE-SECRETE-789", "utf8");

    const imported = await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    expect(imported.data[0]?.status).toBe("indexed");

    const secret = Buffer.from("PIECE-SECRETE-789", "utf8");
    const manifest = JSON.parse(
      decryptIfNeeded(await readFile(join(dataDir, "case-documents", SAMPLE_CASE.id, "manifest.json"))).toString("utf8"),
    ) as { documents: Array<{ storedPath: string; normalizedPath: string }> };
    const doc = manifest.documents[0]!;

    // Original : octets bruts = ciphertext, jamais le contenu client en clair.
    const storedRaw = await readFile(doc.storedPath);
    expect(isEncryptedFile(storedRaw)).toBe(true);
    expect(storedRaw.includes(secret)).toBe(false);
    expect(decryptIfNeeded(storedRaw).toString("utf8")).toBe("PIECE-SECRETE-789");

    // Sidecar markdown normalisé : idem, illisible sur disque, restitué via le lecteur tolérant.
    const sidecarRaw = await readFile(doc.normalizedPath);
    expect(isEncryptedFile(sidecarRaw)).toBe(true);
    expect(sidecarRaw.includes(secret)).toBe(false);
    expect(await readTextFileMaybeEncrypted(doc.normalizedPath)).toContain("PIECE-SECRETE-789");
  });

  it("lit encore les pièces héritées en clair (fallback pré-chiffrement)", async () => {
    const dataDir = await tempDir();
    const sha256 = "c".repeat(64);
    const storedPath = join(dataDir, "case-documents", SAMPLE_CASE.id, "originals", "piece.txt", sha256, "piece.txt");
    const normalizedPath = join(dataDir, "case-documents", SAMPLE_CASE.id, "normalized", sha256, `${sha256}.md`);
    await mkdir(dirname(storedPath), { recursive: true });
    await mkdir(dirname(normalizedPath), { recursive: true });
    // Fichiers écrits EN CLAIR, comme avant le chiffrement au repos (héritage).
    await writeFile(storedPath, "Original hérité en clair", "utf8");
    await writeFile(normalizedPath, "# piece.txt\n\nMarkdown hérité en clair\n", "utf8");
    await writeFile(
      join(dataDir, "case-documents", SAMPLE_CASE.id, "manifest.json"),
      JSON.stringify({
        documents: [
          {
            id: sha256,
            caseId: SAMPLE_CASE.id,
            originalName: "piece.txt",
            sourcePath: join(dataDir, "piece.txt"),
            sourceRootName: "piece.txt",
            sourceRelativePath: "piece.txt",
            storedPath,
            anythingLocation: null,
            sizeBytes: 24,
            sha256,
            status: "indexed",
            createdAt: new Date().toISOString(),
            normalizedPath,
            normalizationEngine: "text-direct",
            metadataPath: null,
          },
        ],
      }),
      "utf8",
    );

    const content = await getCaseDocumentContent({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      documentId: sha256,
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    expect(content.content).toBe("# piece.txt\n\nMarkdown hérité en clair\n");

    const original = await resolveCaseDocumentOriginal({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      documentId: sha256,
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    expect(original.bytes.toString("utf8")).toBe("Original hérité en clair");
  });

  it("throws case document not found for an unknown documentId", async () => {
    const dataDir = await tempDir();
    await expect(
      getCaseDocumentContent({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        documentId: "0".repeat(64),
        dataDir,
        cases: makePraxiaCtx().cases,
      }),
    ).rejects.toThrow("case document not found");
  });

  it("deletes stored file, normalized sidecar, and removes manifest entry", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "piece.txt");
    await writeFile(sourcePath, "Supprimer", "utf8");
    const imported = await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    const manifest = JSON.parse(
      decryptIfNeeded(await readFile(join(dataDir, "case-documents", SAMPLE_CASE.id, "manifest.json"))).toString("utf8"),
    ) as { documents: Array<{ storedPath: string; normalizedPath: string; metadataPath: string | null }> };
    const storedPath = manifest.documents[0]?.storedPath ?? "";
    const normalizedPath = manifest.documents[0]?.normalizedPath ?? "";

    const removed = await removeCaseDocument({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      documentId: imported.data[0]?.id ?? "",
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    expect(removed).toEqual({ removed: true });
    await expect(stat(storedPath)).rejects.toThrow();
    await expect(stat(normalizedPath)).rejects.toThrow();
    await expect(stat(dirname(normalizedPath))).rejects.toThrow();
    const listed = await listCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    expect(listed.data).toEqual([]);
  });

  it("keeps manifest entry when normalized sidecar deletion fails so deletion can be retried", async () => {
    const dataDir = await tempDir();
    const sourceDir = await tempDir();
    const sourcePath = join(sourceDir, "piece.txt");
    const sha256 = "b".repeat(64);
    const storedPath = join(dataDir, "case-documents", SAMPLE_CASE.id, "originals", "piece.txt", sha256, "piece.txt");
    const normalizedPath = join(dataDir, "case-documents", SAMPLE_CASE.id, "normalized", "legacy.md");
    await writeFile(sourcePath, "source", "utf8");
    await mkdir(dirname(storedPath), { recursive: true });
    await mkdir(normalizedPath, { recursive: true });
    await writeFile(storedPath, "stored", "utf8");
    await writeFile(
      join(dataDir, "case-documents", SAMPLE_CASE.id, "manifest.json"),
      JSON.stringify({
        documents: [
          {
            id: "legacy",
            caseId: SAMPLE_CASE.id,
            originalName: "piece.txt",
            sourcePath,
            sourceRootName: "piece.txt",
            sourceRelativePath: "piece.txt",
            storedPath,
            anythingLocation: null,
            sizeBytes: 6,
            sha256,
            status: "indexed",
            createdAt: new Date().toISOString(),
            normalizedPath,
            normalizationEngine: "text-direct",
            metadataPath: null,
          },
        ],
      }),
      "utf8",
    );

    await expect(
      removeCaseDocument({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        documentId: "legacy",
        dataDir,
        cases: makePraxiaCtx().cases,
      }),
    ).rejects.toThrow();

    const listed = await listCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    expect(listed.data).toHaveLength(1);
    expect(listed.data[0]).toMatchObject({ id: "legacy", normalized_path: normalizedPath });
  });

  it("refuses unsupported extension", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "malware.exe");
    await writeFile(sourcePath, "nope", "utf8");

    await expect(
      importCaseDocuments({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        sourcePaths: [sourcePath],
        dataDir,
        cases: makePraxiaCtx().cases,
      }),
    ).rejects.toThrow("unsupported document extension");
  });

  it("refuses relative source paths", async () => {
    const dataDir = await tempDir();

    await expect(
      importCaseDocuments({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        sourcePaths: ["relative.txt"],
        dataDir,
        cases: makePraxiaCtx().cases,
      }),
    ).rejects.toThrow("source path must be absolute");
  });

  it("refuses symlinks encountered while expanding selected sources", async () => {
    const dataDir = await tempDir();
    const sourceDir = await tempDir();
    const targetPath = join(sourceDir, "target.txt");
    const linkPath = join(sourceDir, "linked.txt");
    await writeFile(targetPath, "link target", "utf8");
    await symlink(targetPath, linkPath);

    await expect(
      importCaseDocuments({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        sourcePaths: [sourceDir],
        dataDir,
        cases: makePraxiaCtx().cases,
      }),
    ).rejects.toThrow("symlink source paths are not allowed");
  });

  it("does not re-import duplicate imports in the same case", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "piece.txt");
    await writeFile(sourcePath, "Doublon", "utf8");

    const first = await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    const second = await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    expect(second.data).toEqual(first.data);
    const listed = await listCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    expect(listed.data).toHaveLength(1);
  });

  it("rolls back copied files and normalized dirs when a later import step fails", async () => {
    const dataDir = await tempDir();
    const sourceDir = await tempDir();
    const firstPath = join(sourceDir, "first.txt");
    const secondPath = join(sourceDir, "second.txt");
    await writeFile(firstPath, "Premier", "utf8");
    await writeFile(secondPath, "Second", "utf8");
    let calls = 0;
    const normalizeDocument = vi.fn(
      async (normalizationInput: Parameters<typeof defaultNormalizeDocument>[0]) => {
        calls += 1;
        if (calls === 2) throw new Error("normalize failed");
        await writeFile(join(normalizationInput.normalizedDir, `${normalizationInput.baseName}.md`), "# Piece\n", "utf8");
        return {
          markdownPath: join(normalizationInput.normalizedDir, `${normalizationInput.baseName}.md`),
          metadataPath: null,
          engine: "text-direct",
        };
      },
    );

    await expect(
      importCaseDocuments({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        sourcePaths: [firstPath, secondPath],
        dataDir,
        cases: makePraxiaCtx().cases,
        normalizeDocument,
      }),
    ).rejects.toThrow("normalize failed");

    const firstHash = createHash("sha256").update("Premier").digest("hex");
    const secondHash = createHash("sha256").update("Second").digest("hex");
    await expect(
      stat(join(dataDir, "case-documents", SAMPLE_CASE.id, "originals", "first.txt", firstHash, "first.txt")),
    ).rejects.toThrow();
    await expect(
      stat(join(dataDir, "case-documents", SAMPLE_CASE.id, "originals", "second.txt", secondHash, "second.txt")),
    ).rejects.toThrow();
    await expect(stat(join(dataDir, "case-documents", SAMPLE_CASE.id, "normalized", firstHash))).rejects.toThrow();
    await expect(stat(join(dataDir, "case-documents", SAMPLE_CASE.id, "normalized", secondHash))).rejects.toThrow();
    await expect(
      readFile(join(dataDir, "case-documents", SAMPLE_CASE.id, "manifest.json"), "utf8"),
    ).rejects.toThrow();
  });

  it("removes the per-document normalized directory when an import step fails after normalization", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "piece.txt");
    const contents = "Sidecar cleanup";
    const sha256 = createHash("sha256").update(contents).digest("hex");
    await writeFile(sourcePath, contents, "utf8");
    const documentNormalizedDir = join(dataDir, "case-documents", SAMPLE_CASE.id, "normalized", sha256);
    const normalizeDocument = vi.fn(
      async (normalizationInput: Parameters<typeof defaultNormalizeDocument>[0]) => {
        await writeFile(join(normalizationInput.normalizedDir, `${normalizationInput.baseName}.md`), "# Piece\n", "utf8");
        await writeFile(join(normalizationInput.normalizedDir, "unexpected.sidecar"), "temporary", "utf8");
        throw new Error("normalize failed");
      },
    );

    await expect(
      importCaseDocuments({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        sourcePaths: [sourcePath],
        dataDir,
        cases: makePraxiaCtx().cases,
        normalizeDocument,
      }),
    ).rejects.toThrow("normalize failed");

    expect(normalizeDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        normalizedDir: documentNormalizedDir,
        baseName: sha256,
      }),
    );
    await expect(stat(documentNormalizedDir)).rejects.toThrow();
  });

  it("refuses a tampered manifest storedPath outside the case originals directory", async () => {
    const dataDir = await tempDir();
    const externalDir = await tempDir();
    const externalPath = join(externalDir, "external.txt");
    await writeFile(externalPath, "do not delete", "utf8");
    await mkdir(join(dataDir, "case-documents", SAMPLE_CASE.id), { recursive: true });
    await writeFile(
      join(dataDir, "case-documents", SAMPLE_CASE.id, "manifest.json"),
      JSON.stringify({
        documents: [
          {
            id: "tampered",
            caseId: SAMPLE_CASE.id,
            originalName: "external.txt",
            sourcePath: externalPath,
            storedPath: externalPath,
            anythingLocation: null,
            sizeBytes: 13,
            sha256: "a".repeat(64),
            status: "indexed",
            createdAt: new Date().toISOString(),
          },
        ],
      }),
      "utf8",
    );

    await expect(
      removeCaseDocument({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        documentId: "tampered",
        dataDir,
        cases: makePraxiaCtx().cases,
      }),
    ).rejects.toThrow("invalid case document manifest");

    await expect(readFile(externalPath, "utf8")).resolves.toBe("do not delete");
  });

  it("rejects import when a pre-existing originals parent symlink escapes case storage", async () => {
    const dataDir = await tempDir();
    const sourceDir = await tempDir();
    const externalDir = await tempDir();
    const sourcePath = join(sourceDir, "piece.txt");
    const originals = join(dataDir, "case-documents", SAMPLE_CASE.id, "originals");
    await writeFile(sourcePath, "escaped copy", "utf8");
    await mkdir(originals, { recursive: true });
    await symlink(externalDir, join(originals, "piece.txt"));

    await expect(
      importCaseDocuments({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        sourcePaths: [sourcePath],
        dataDir,
        cases: makePraxiaCtx().cases,
      }),
    ).rejects.toThrow("case document storage path escaped originals directory");

    await expect(readFile(join(externalDir, "piece.txt"), "utf8")).rejects.toThrow();
  });

  it("rejects import when a pre-existing originals leaf symlink targets an external file", async () => {
    const dataDir = await tempDir();
    const sourceDir = await tempDir();
    const externalDir = await tempDir();
    const sourcePath = join(sourceDir, "piece.txt");
    const externalPath = join(externalDir, "external.txt");
    const contents = "escaped leaf copy";
    const sha256 = createHash("sha256").update(contents).digest("hex");
    const storedPath = join(
      dataDir,
      "case-documents",
      SAMPLE_CASE.id,
      "originals",
      "piece.txt",
      sha256,
      "piece.txt",
    );
    await writeFile(sourcePath, contents, "utf8");
    await writeFile(externalPath, "do not overwrite", "utf8");
    await mkdir(join(storedPath, ".."), { recursive: true });
    await symlink(externalPath, storedPath);

    await expect(
      importCaseDocuments({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        sourcePaths: [sourcePath],
        dataDir,
        cases: makePraxiaCtx().cases,
      }),
    ).rejects.toThrow("case document storage path escaped originals directory");

    await expect(readFile(externalPath, "utf8")).resolves.toBe("do not overwrite");
  });

  it("rejects import when a pre-existing normalized output symlink escapes case storage", async () => {
    const dataDir = await tempDir();
    const sourceDir = await tempDir();
    const externalDir = await tempDir();
    const sourcePath = join(sourceDir, "piece.txt");
    const contents = "escaped normalized output";
    const sha256 = createHash("sha256").update(contents).digest("hex");
    const outputDir = join(dataDir, "case-documents", SAMPLE_CASE.id, "normalized", sha256);
    const normalizeDocument = vi.fn(
      async (normalizationInput: Parameters<typeof defaultNormalizeDocument>[0]) => {
        await writeFile(join(normalizationInput.normalizedDir, `${normalizationInput.baseName}.md`), "mutated", "utf8");
        return {
          markdownPath: join(normalizationInput.normalizedDir, `${normalizationInput.baseName}.md`),
          metadataPath: null,
          engine: "text-direct",
        };
      },
    );
    await writeFile(sourcePath, contents, "utf8");
    await mkdir(dirname(outputDir), { recursive: true });
    await symlink(externalDir, outputDir);

    await expect(
      importCaseDocuments({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        sourcePaths: [sourcePath],
        dataDir,
        cases: makePraxiaCtx().cases,
        normalizeDocument,
      }),
    ).rejects.toThrow("case document storage path escaped normalized directory");

    expect(normalizeDocument).not.toHaveBeenCalled();
    await expect(readFile(join(externalDir, `${sha256}.md`), "utf8")).rejects.toThrow();
  });

  it("rejects removal when a manifest storedPath parent symlink escapes case storage", async () => {
    const dataDir = await tempDir();
    const sourceDir = await tempDir();
    const externalDir = await tempDir();
    const sourcePath = join(sourceDir, "piece.txt");
    const originals = join(dataDir, "case-documents", SAMPLE_CASE.id, "originals");
    const linkedParent = join(originals, "linked");
    const externalPath = join(linkedParent, "external.txt");
    await writeFile(sourcePath, "source", "utf8");
    await writeFile(join(externalDir, "external.txt"), "do not delete", "utf8");
    await mkdir(originals, { recursive: true });
    await symlink(externalDir, linkedParent);
    await writeFile(
      join(dataDir, "case-documents", SAMPLE_CASE.id, "manifest.json"),
      JSON.stringify({
        documents: [
          {
            id: "tampered",
            caseId: SAMPLE_CASE.id,
            originalName: "external.txt",
            sourcePath,
            storedPath: externalPath,
            anythingLocation: null,
            sizeBytes: 13,
            sha256: "a".repeat(64),
            status: "indexed",
            createdAt: new Date().toISOString(),
          },
        ],
      }),
      "utf8",
    );

    await expect(
      removeCaseDocument({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        documentId: "tampered",
        dataDir,
        cases: makePraxiaCtx().cases,
      }),
    ).rejects.toThrow("case document storage path escaped originals directory");

    await expect(readFile(join(externalDir, "external.txt"), "utf8")).resolves.toBe("do not delete");
  });

  it("expands folders recursively and skips hidden files and node_modules", async () => {
    const dataDir = await tempDir();
    const sourceDir = await tempDir();
    await mkdir(join(sourceDir, "nested"), { recursive: true });
    await mkdir(join(sourceDir, ".hidden"), { recursive: true });
    await mkdir(join(sourceDir, "node_modules", "pkg"), { recursive: true });
    await writeFile(join(sourceDir, "root.txt"), "root", "utf8");
    await writeFile(join(sourceDir, "nested", "child.md"), "child", "utf8");
    await writeFile(join(sourceDir, ".hidden", "secret.txt"), "secret", "utf8");
    await writeFile(join(sourceDir, "node_modules", "pkg", "index.txt"), "dependency", "utf8");

    const result = await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourceDir],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    expect(result.data.map((document) => document.name).sort()).toEqual(["child.md", "root.txt"]);
  });

  describe("course d'écriture du manifeste", () => {
    it("deux imports concurrents + worker entre les deux conservent normalizedPath", async () => {
      const dataDir = await tempDir();
      const cases = makePraxiaCtx().cases;
      const base = { caseId: SAMPLE_CASE.id, cabinetId: "cab-1", dataDir, cases };
      const write = async (name: string, text: string) => {
        const path = join(dataDir, name);
        await writeFile(path, text, "utf8");
        return path;
      };
      const convocation = await write("convocation.txt", "Conseil de prud'hommes");
      const lettre = await write("lettre.txt", "Lettre de licenciement");
      const contrat = await write("contrat.txt", "Contrat de travail");

      // Pièce déjà importée : le worker la passera à « indexed » pendant les deux imports.
      const seeded = await importCaseDocumentsAsync({ ...base, sourcePaths: [convocation] });
      const convocationSha = seeded.data[0]!.id;

      // Tout démarre dans le même tick : deux imports + la mise à jour du worker.
      await Promise.all([
        importCaseDocumentsAsync({ ...base, sourcePaths: [lettre] }),
        updateCaseDocumentManifest(dataDir, SAMPLE_CASE.id, (m) => {
          const d = m.documents.find((x) => x.id === convocationSha)!;
          d.status = "indexed";
          d.normalizedPath = join(
            dataDir, "case-documents", SAMPLE_CASE.id, "normalized", convocationSha, `${convocationSha}.md`,
          );
        }),
        importCaseDocumentsAsync({ ...base, sourcePaths: [contrat] }),
      ]);

      const m = await readCaseDocumentManifest(dataDir, SAMPLE_CASE.id);
      expect(m.documents).toHaveLength(3);
      expect(m.documents.find((d) => d.sha256 === convocationSha)!.normalizedPath).not.toBeNull();
    });

    it("retryCaseDocument remet en file une pièce indexée sans aperçu, pas une pièce complète", async () => {
      const dataDir = await tempDir();
      const cases = makePraxiaCtx().cases;
      const base = { caseId: SAMPLE_CASE.id, cabinetId: "cab-1", dataDir, cases };
      const src = join(dataDir, "convocation.txt");
      await writeFile(src, "Conseil de prud'hommes", "utf8");
      const sha = (await importCaseDocuments({ ...base, sourcePaths: [src] })).data[0]!.id;

      expect(await retryCaseDocument({ ...base, documentId: sha })).toEqual({ requeued: false });

      const { rm } = await import("node:fs/promises");
      const entry = (await readCaseDocumentManifest(dataDir, SAMPLE_CASE.id)).documents[0]!;
      await rm(entry.normalizedPath!, { force: true });
      expect(await retryCaseDocument({ ...base, documentId: sha })).toEqual({ requeued: true });
      const after = (await readCaseDocumentManifest(dataDir, SAMPLE_CASE.id)).documents[0]!;
      expect(after.status).toBe("queued");
    });

    it("repairNormalizedPaths recâble une entrée indexée sans chemin dont le sidecar existe", async () => {
      const dataDir = await tempDir();
      const cases = makePraxiaCtx().cases;
      const base = { caseId: SAMPLE_CASE.id, cabinetId: "cab-1", dataDir, cases };
      const src = join(dataDir, "convocation.txt");
      await writeFile(src, "Conseil de prud'hommes", "utf8");
      const imported = await importCaseDocuments({ ...base, sourcePaths: [src] });
      const sha = imported.data[0]!.id;
      await updateCaseDocumentManifest(dataDir, SAMPLE_CASE.id, (m) => {
        m.documents[0]!.normalizedPath = null;
      });

      expect(await repairNormalizedPaths(dataDir, SAMPLE_CASE.id)).toBe(1);
      expect((await getCaseDocumentContent({ ...base, documentId: sha })).content).toContain("Conseil de prud'hommes");
      expect(await repairNormalizedPaths(dataDir, SAMPLE_CASE.id)).toBe(0);
    });
  });
});

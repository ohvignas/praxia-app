// Audit H1 : le cache des pages PDF rendues (page-cache/<sha>/p-<n>.png) ne doit
// jamais contenir de PNG en clair (secret professionnel), ne doit pas finir dans
// le cache HTTP de Chromium (no-store) et doit être purgé à la suppression de la pièce.
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { renderCaseDocumentPage } from "../../src/api/v1/praxia/cases/document-pages.js";
import { importCaseDocuments, removeCaseDocument } from "../../src/api/v1/praxia/cases/documents.js";
import { decryptBytes, isEncryptedFile, writeEncryptedTextFile } from "../../src/api/v1/praxia/cases/file-crypto.js";
import { handleGetCaseDocumentPage } from "../../src/api/v1/praxia/cases/handlers.js";
import { caseDocumentsRoot } from "../../src/api/v1/praxia/cases/manifest.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const FAKE_PNG = Buffer.concat([PNG_SIGNATURE, Buffer.from("fake-page-pixels")]);

const tempDirs: string[] = [];
const ORIGINAL_ENV = { ...process.env };

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "praxia-document-pages-"));
  tempDirs.push(dir);
  return dir;
}

beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

beforeEach(async () => {
  // pdftoppm factice : écrit un PNG minimal à `<prefix>-<page>.png` (comme poppler).
  const binDir = await tempDir();
  const pngPath = join(binDir, "page.png");
  await writeFile(pngPath, FAKE_PNG);
  const bin = join(binDir, "pdftoppm");
  await writeFile(
    bin,
    `#!/bin/sh\nfor a in "$@"; do prefix="$a"; done\ncp "${pngPath}" "$prefix-$5.png"\n`,
  );
  await chmod(bin, 0o755);
  process.env.PRAXIA_PDFTOPPM_BIN = bin;
});

afterEach(async () => {
  process.env = { ...ORIGINAL_ENV, PRAXIA_DB_KEY: "07".repeat(32) };
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { force: true, recursive: true })));
});

async function importPiece(dataDir: string) {
  const sourceDir = await tempDir();
  const sourcePath = join(sourceDir, "piece.pdf");
  await writeFile(sourcePath, "%PDF-1.4 pièce confidentielle", "utf8");
  const ctx = makePraxiaCtx();
  const result = await importCaseDocuments({
    caseId: SAMPLE_CASE.id,
    cabinetId: "cab-1",
    sourcePaths: [sourcePath],
    dataDir,
    cases: ctx.cases,
    // Normaliseur factice : la normalisation n'est pas l'objet de ces tests.
    normalizeDocument: async ({ normalizedDir, baseName }) => {
      const markdownPath = join(normalizedDir, `${baseName}.md`);
      await writeEncryptedTextFile(markdownPath, "pièce confidentielle");
      return { markdownPath, metadataPath: null, engine: "text-direct" as const };
    },
  });
  const doc = result.data[0]!;
  return { ctx, documentId: doc.id };
}

async function pageCacheFiles(dataDir: string): Promise<string[]> {
  const root = join(caseDocumentsRoot(dataDir, SAMPLE_CASE.id), "page-cache");
  const out: string[] = [];
  async function walk(dir: string): Promise<void> {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else out.push(full);
    }
  }
  await walk(root).catch(() => {});
  return out;
}

function renderInput(dataDir: string, documentId: string, ctx: ReturnType<typeof makePraxiaCtx>) {
  return { caseId: SAMPLE_CASE.id, cabinetId: "cab-1", documentId, page: 1, dataDir, cases: ctx.cases };
}

describe("page-cache des pièces PDF (audit H1)", () => {
  it("écrit le cache chiffré PRXENC1, jamais un PNG en clair", async () => {
    const dataDir = await tempDir();
    const { ctx, documentId } = await importPiece(dataDir);

    await renderCaseDocumentPage(renderInput(dataDir, documentId, ctx));

    const files = await pageCacheFiles(dataDir);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const raw = await readFile(file);
      expect(raw.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)).toBe(false);
      expect(isEncryptedFile(raw)).toBe(true);
      expect(decryptBytes(raw).equals(FAKE_PNG)).toBe(true);
    }
  });

  it("la route renvoie le PNG déchiffré avec Cache-Control: no-store (rendu puis cache)", async () => {
    const dataDir = await tempDir();
    const { ctx, documentId } = await importPiece(dataDir);

    for (let i = 0; i < 2; i++) {
      const outcome = await handleGetCaseDocumentPage(SAMPLE_CASE.id, documentId, 1, "valid-token", ctx, { dataDir });
      expect("bytes" in outcome).toBe(true);
      if (!("bytes" in outcome)) return;
      expect(outcome.bytes.contentType).toBe("image/png");
      expect(outcome.bytes.cacheControl).toBe("no-store");
      expect(outcome.bytes.data.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)).toBe(true);
      expect(outcome.bytes.data.equals(FAKE_PNG)).toBe(true);
    }
  });

  it("migre un ancien PNG en clair du cache : il n'est plus en clair après lecture", async () => {
    const dataDir = await tempDir();
    const { ctx, documentId } = await importPiece(dataDir);
    await renderCaseDocumentPage(renderInput(dataDir, documentId, ctx));
    const [cached] = await pageCacheFiles(dataDir);
    await writeFile(cached!, FAKE_PNG); // ancien cache en clair (avant correctif)

    const { bytes } = await renderCaseDocumentPage(renderInput(dataDir, documentId, ctx));

    expect(bytes.equals(FAKE_PNG)).toBe(true);
    for (const file of await pageCacheFiles(dataDir)) {
      const raw = await readFile(file);
      expect(raw.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)).toBe(false);
      expect(isEncryptedFile(raw)).toBe(true);
    }
  });

  it("en mode strict, un ancien PNG en clair n'est jamais servi tel quel : supprimé puis re-rendu chiffré", async () => {
    const dataDir = await tempDir();
    const { ctx, documentId } = await importPiece(dataDir);
    await renderCaseDocumentPage(renderInput(dataDir, documentId, ctx));
    const [cached] = await pageCacheFiles(dataDir);
    const legacy = Buffer.concat([PNG_SIGNATURE, Buffer.from("ancien-rendu-en-clair")]);
    await writeFile(cached!, legacy);
    process.env.PRAXIA_REQUIRE_ENCRYPTED = "1";

    const { bytes } = await renderCaseDocumentPage(renderInput(dataDir, documentId, ctx));

    expect(bytes.equals(legacy)).toBe(false);
    expect(bytes.equals(FAKE_PNG)).toBe(true);
    const raw = await readFile(cached!);
    expect(isEncryptedFile(raw)).toBe(true);
  });

  it("cache indéchiffrable (tronqué, autre clé) : supprimé et re-rendu au lieu d'un échec permanent", async () => {
    const dataDir = await tempDir();
    const { ctx, documentId } = await importPiece(dataDir);
    await renderCaseDocumentPage(renderInput(dataDir, documentId, ctx));
    const [cached] = await pageCacheFiles(dataDir);
    const raw = await readFile(cached!);
    await writeFile(cached!, raw.subarray(0, raw.length - 5)); // tronqué → auth GCM KO

    const { bytes } = await renderCaseDocumentPage(renderInput(dataDir, documentId, ctx));

    expect(bytes.equals(FAKE_PNG)).toBe(true);
    expect(decryptBytes(await readFile(cached!)).equals(FAKE_PNG)).toBe(true);
  });

  it("ancien cache en clair qui n'est pas un PNG complet (écriture partielle) : jamais migré tel quel", async () => {
    const dataDir = await tempDir();
    const { ctx, documentId } = await importPiece(dataDir);
    await renderCaseDocumentPage(renderInput(dataDir, documentId, ctx));
    const [cached] = await pageCacheFiles(dataDir);
    await writeFile(cached!, Buffer.alloc(0));

    const { bytes } = await renderCaseDocumentPage(renderInput(dataDir, documentId, ctx));

    expect(bytes.equals(FAKE_PNG)).toBe(true);
  });

  it("rendus concurrents de la même page : tous réussissent", async () => {
    const dataDir = await tempDir();
    const { ctx, documentId } = await importPiece(dataDir);

    const results = await Promise.all(
      Array.from({ length: 6 }, () => renderCaseDocumentPage(renderInput(dataDir, documentId, ctx))),
    );

    for (const r of results) expect(r.bytes.equals(FAKE_PNG)).toBe(true);
    expect((await pageCacheFiles(dataDir)).map((f) => f.split("/").pop())).toEqual(["p-1.png"]);
  });

  it("supprimer la pièce purge son dossier page-cache", async () => {
    const dataDir = await tempDir();
    const { ctx, documentId } = await importPiece(dataDir);
    await renderCaseDocumentPage(renderInput(dataDir, documentId, ctx));
    const pageCacheRoot = join(caseDocumentsRoot(dataDir, SAMPLE_CASE.id), "page-cache");
    const [shaDir] = await readdir(pageCacheRoot);
    expect(shaDir).toBeDefined();

    await removeCaseDocument({ caseId: SAMPLE_CASE.id, cabinetId: "cab-1", documentId, dataDir, cases: ctx.cases });

    await expect(stat(join(pageCacheRoot, shaDir!))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("aucun fichier de rendu intermédiaire en clair ne reste dans le cache", async () => {
    const dataDir = await tempDir();
    const { ctx, documentId } = await importPiece(dataDir);
    await mkdir(join(caseDocumentsRoot(dataDir, SAMPLE_CASE.id), "page-cache"), { recursive: true });

    await renderCaseDocumentPage(renderInput(dataDir, documentId, ctx));

    const names = (await pageCacheFiles(dataDir)).map((f) => f.split("/").pop());
    expect(names).toEqual(["p-1.png"]);
  });
});

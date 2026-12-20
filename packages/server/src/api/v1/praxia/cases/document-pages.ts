// Server-side PDF page rendering (poppler: pdfinfo + pdftoppm). Renders any PDF
// — including scanned/JBIG2 government documents that pdf.js fails to draw — to
// PNG page images for the in-app viewer. Pages are cached on disk per document,
// encrypted at rest (PRXENC1) like the originals.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { CaseStore } from "../context.js";
import { resolveDocumentRuntime } from "./document-runtime.js";
import { decryptBytes, encryptBytes, isEncryptedFile, withDecryptedTempFile } from "./file-crypto.js";
import {
  caseDocumentsRoot,
  isPathInsideOrEqual,
  originalsDir,
  readCaseDocumentManifest,
} from "./manifest.js";
import { toolEnv } from "./tool-env.js";

const RENDER_DPI = 150;
const RENDER_TIMEOUT_MS = 60_000;

/** Exporté pour le test qui prouve qu'un outil lancé ne voit aucun secret de l'app. */
export function run(bin: string, args: string[], timeoutMs: number): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "ignore"], env: toolEnv() });
    let stdout = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.on("error", () => {
      clearTimeout(timer);
      resolve({ code: -1, stdout });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout });
    });
  });
}

async function resolveStoredPdf(input: {
  caseId: string;
  cabinetId: string;
  documentId: string;
  dataDir: string;
  cases: CaseStore;
}): Promise<{ storedPath: string; sha256: string }> {
  const found = await input.cases.get({ id: input.caseId, cabinet_id: input.cabinetId });
  if (found === null) throw new Error("case not found");
  const manifest = await readCaseDocumentManifest(input.dataDir, input.caseId);
  const doc = manifest.documents.find((d) => d.id === input.documentId);
  if (!doc) throw new Error("case document not found");
  // Path check: the stored file must live under this case's originals dir.
  const root = await realpath(originalsDir(input.dataDir, input.caseId)).catch(() => originalsDir(input.dataDir, input.caseId));
  const real = await realpath(doc.storedPath).catch(() => doc.storedPath);
  if (!isPathInsideOrEqual(real, root)) throw new Error("case document not found");
  return { storedPath: doc.storedPath, sha256: doc.sha256 };
}

/** Page count via `pdfinfo`. */
export async function getCaseDocumentPageCount(input: {
  caseId: string;
  cabinetId: string;
  documentId: string;
  dataDir: string;
  cases: CaseStore;
}): Promise<{ pages: number }> {
  const { storedPath } = await resolveStoredPdf(input);
  const bin = process.env.PRAXIA_PDFINFO_BIN?.trim() || "pdfinfo";
  // The original PDF is encrypted at rest (E3); poppler reads a real file by
  // path, so decrypt to a short-lived temp file first.
  const { code, stdout } = await withDecryptedTempFile(storedPath, ".pdf", (tmp) =>
    run(bin, [tmp], RENDER_TIMEOUT_MS),
  );
  if (code !== 0) return { pages: 0 };
  const m = stdout.match(/^Pages:\s+(\d+)/m);
  return { pages: m ? Number.parseInt(m[1]!, 10) : 0 };
}

/**
 * Page-cache directory of one document. Rendered pages are confidential client
 * content (secret professionnel): they are stored encrypted (PRXENC1), like the
 * originals, and purged with the document (`removeCaseDocument`).
 */
export function pageCacheDir(dataDir: string, caseId: string, sha256: string): string {
  return join(caseDocumentsRoot(dataDir, caseId), "page-cache", sha256);
}

/** Decrypted PNG from the cache, or null if absent / legacy plaintext not reusable. */
async function readCachedPage(cached: string): Promise<Buffer | null> {
  let raw: Buffer;
  try {
    raw = await readFile(cached);
  } catch {
    return null; // not cached yet → render
  }
  if (isEncryptedFile(raw)) {
    try {
      return decryptBytes(raw);
    } catch {
      // Unreadable (truncated, other key): drop it and re-render rather than
      // failing on every request.
      await rm(cached, { force: true });
      return null;
    }
  }
  // Legacy plaintext (pre-H1 cache). Strict mode never serves cleartext, and a
  // partial/non-PNG file is never migrated as-is: drop it and re-render.
  // Otherwise migrate a complete legacy PNG in place (encrypt) and serve it.
  if (process.env.PRAXIA_REQUIRE_ENCRYPTED === "1" || !isPng(raw)) {
    await rm(cached, { force: true });
    return null;
  }
  await writeEncryptedAtomic(cached, raw);
  return raw;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isPng(buf: Buffer): boolean {
  return buf.length > PNG_SIGNATURE.length && buf.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
}

async function writeEncryptedAtomic(path: string, plain: Buffer): Promise<void> {
  const tmp = `${path}.${randomUUID()}.tmp`;
  await writeFile(tmp, encryptBytes(plain));
  await rename(tmp, path);
}

/**
 * Render (and cache, encrypted) one page to PNG via pdftoppm. Returns the
 * decrypted PNG bytes. Cache: <case-documents>/<case>/page-cache/<sha>/p-<n>.png
 * (PRXENC1). pdftoppm writes its cleartext output in a short-lived temp dir.
 */
export async function renderCaseDocumentPage(input: {
  caseId: string;
  cabinetId: string;
  documentId: string;
  page: number;
  dataDir: string;
  cases: CaseStore;
}): Promise<{ bytes: Buffer }> {
  const { storedPath, sha256 } = await resolveStoredPdf(input);
  const cacheDir = pageCacheDir(input.dataDir, input.caseId, sha256);
  const cached = join(cacheDir, `p-${input.page}.png`);
  const hit = await readCachedPage(cached);
  if (hit !== null) return { bytes: hit };

  await mkdir(cacheDir, { recursive: true });
  const runtime = resolveDocumentRuntime(null, process.env);
  const bin = runtime.pdftoppmBin ?? "pdftoppm";
  // The original PDF is encrypted at rest (E3); pdftoppm reads a real file by
  // path, so decrypt to a short-lived temp file first — and render into that
  // same temp dir, shredded afterwards, so no cleartext PNG lands in the cache.
  const png = await withDecryptedTempFile(storedPath, ".pdf", async (tmp) => {
    const outDir = dirname(tmp);
    const { code } = await run(
      bin,
      ["-png", "-r", String(RENDER_DPI), "-f", String(input.page), "-l", String(input.page), tmp, join(outDir, `r-${input.page}`)],
      RENDER_TIMEOUT_MS,
    );
    if (code !== 0) throw new Error("page render failed");
    // pdftoppm names output r-<page>-<NN>.png (zero-padded).
    const produced = (await readdir(outDir)).find(
      (f) => f.startsWith(`r-${input.page}-`) && f.endsWith(".png"),
    );
    if (!produced) throw new Error("page render produced no image");
    return readFile(join(outDir, produced));
  });
  await writeEncryptedAtomic(cached, png);
  return { bytes: png };
}

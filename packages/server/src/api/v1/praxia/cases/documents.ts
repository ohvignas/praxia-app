import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, readdir, readFile, realpath, rm } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";

import type { ServerAuditLogger } from "../../openai/handler-context.js";
import type { CaseStore } from "../context.js";
import type { CaseDocumentListResponse, CaseDocumentSummary } from "../types.js";
import { createCaseRetrieval } from "./case-retrieval.js";
import { pageCacheDir } from "./document-pages.js";
import { removeDocumentVectors } from "./vector-index.js";
import { blocksFromMarkdown, chunkDocument } from "./document-chunker.js";
import { normalizeDocument as defaultNormalizeDocument } from "./document-normalizer.js";
import { decryptIfNeeded, encryptFileTo, readTextFileMaybeEncrypted } from "./file-crypto.js";
import { createIngestionQueue } from "./ingestion-jobs.js";
import {
  type CaseDocumentManifestEntry,
  assignMissingPieceNumbers,
  isPathInsideOrEqual,
  maxPieceNumber,
  pieceLabelOf,
  normalizedDir,
  originalsDir,
  readCaseDocumentManifest,
  repairNormalizedPaths,
  updateCaseDocumentManifest,
} from "./manifest.js";

const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024;

const SUPPORTED_DOCUMENT_EXTENSIONS = new Set([
  ".pdf",
  ".txt",
  ".md",
  ".docx",
  ".csv",
  ".rtf",
  ".json",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
]);

type NormalizeDocument = typeof defaultNormalizeDocument;

interface SourceRoot {
  rootPath: string;
  rootName: string;
}

interface PreparedSourceFile {
  filePath: string;
  rootPath: string;
  rootName: string;
  relativePath: string;
  safeRootName: string;
  safeRelativePath: string;
  sizeBytes: number;
}

async function logDocumentUpload(
  audit: ServerAuditLogger | undefined,
  args: { userId: number | null | undefined; caseId: string },
): Promise<void> {
  if (!audit) return;
  await audit.log({
    action_type: "document_upload",
    user_id: args.userId ?? null,
    case_file_id: args.caseId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });
}

export async function importCaseDocuments(input: {
  caseId: string;
  cabinetId: string;
  sourcePaths: string[];
  dataDir: string;
  cases: CaseStore;
  normalizeDocument?: NormalizeDocument;
  audit?: ServerAuditLogger;
  userId?: number | null;
}): Promise<CaseDocumentListResponse> {
  await assertCaseExists(input.cases, input.caseId, input.cabinetId);
  const files = await expandSourcePaths(input.sourcePaths);
  const manifest = await readCaseDocumentManifest(input.dataDir, input.caseId);
  const imported: CaseDocumentManifestEntry[] = [];
  const preparedFiles = await prepareSourceFiles(files);
  const copiedPaths: string[] = [];
  const createdNormalizedDirs: string[] = [];
  const newEntries: CaseDocumentManifestEntry[] = [];
  const normalizeDocument = input.normalizeDocument ?? defaultNormalizeDocument;

  try {
    for (const file of preparedFiles) {
      const realSourceBeforeHash = await realpath(file.filePath);
      if (await isSymlink(file.filePath)) throw new Error("symlink source paths are not allowed");
      const sha256 = await hashFile(realSourceBeforeHash);
      const realSourceBeforeCopy = await realpath(file.filePath);
      if (realSourceBeforeCopy !== realSourceBeforeHash || (await isSymlink(file.filePath))) {
        throw new Error("source file changed during import");
      }

      const existing = manifest.documents.find((document) => document.sha256 === sha256);
      if (existing) {
        imported.push(existing);
        continue;
      }

      const storedPath = join(
        originalsDir(input.dataDir, input.caseId),
        file.safeRootName,
        sha256,
        file.safeRelativePath,
      );
      await mkdir(dirname(storedPath), { recursive: true });
      await assertRealPathInside(dirname(storedPath), originalsDir(input.dataDir, input.caseId), "originals");
      await assertNoLeafSymlink(storedPath);
      await encryptFileTo(realSourceBeforeCopy, storedPath);
      copiedPaths.push(storedPath);
      const outputDir = normalizedDocumentDir(input.dataDir, input.caseId, sha256);
      await mkdir(normalizedDir(input.dataDir, input.caseId), { recursive: true });
      await assertNoDirectoryLeafSymlink(outputDir);
      await mkdir(outputDir, { recursive: true });
      await assertNoDirectoryLeafSymlink(outputDir);
      await assertRealPathInside(outputDir, normalizedDir(input.dataDir, input.caseId), "normalized");
      createdNormalizedDirs.push(outputDir);
      const normalized = await normalizeDocument({
        originalPath: storedPath,
        normalizedDir: outputDir,
        baseName: sha256,
      });
      const entry: CaseDocumentManifestEntry = {
        id: sha256,
        caseId: input.caseId,
        originalName: basename(file.filePath),
        sourcePath: file.filePath,
        sourceRootName: file.rootName,
        sourceRelativePath: file.relativePath,
        storedPath,
        anythingLocation: null,
        sizeBytes: file.sizeBytes,
        sha256,
        status: "indexed",
        createdAt: new Date().toISOString(),
        normalizedPath: normalized.markdownPath,
        normalizationEngine: normalized.engine,
        metadataPath: normalized.metadataPath,
        error: null,
        indexedAt: new Date().toISOString(),
      };
      manifest.documents.push(entry);
      imported.push(entry);
      newEntries.push(entry);
      await logDocumentUpload(input.audit, { userId: input.userId, caseId: input.caseId });
    }

    const updated = await updateCaseDocumentManifest(input.dataDir, input.caseId, (current) => {
      assignMissingPieceNumbers(current);
      for (const entry of newEntries) {
        if (current.documents.some((d) => d.sha256 === entry.sha256)) continue;
        entry.pieceNumber = maxPieceNumber(current) + 1;
        current.documents.push(entry);
      }
    });
    refreshImported(imported, updated.documents);
    await indexNewEntries(input.dataDir, input.caseId, newEntries);
  } catch (error) {
    await rollbackImport(copiedPaths, createdNormalizedDirs);
    throw error;
  }

  return { data: imported.map(toResponse) };
}

/**
 * Fast async import: copy originals, write manifest entries as "queued",
 * enqueue ingestion jobs, return immediately. Caller fires
 * `worker.processCase(caseId)` in background.
 */
export async function importCaseDocumentsAsync(input: {
  caseId: string;
  cabinetId: string;
  sourcePaths: string[];
  dataDir: string;
  cases: CaseStore;
  audit?: ServerAuditLogger;
  userId?: number | null;
}): Promise<CaseDocumentListResponse> {
  await assertCaseExists(input.cases, input.caseId, input.cabinetId);
  const files = await expandSourcePaths(input.sourcePaths);
  const manifest = await readCaseDocumentManifest(input.dataDir, input.caseId);
  const preparedFiles = await prepareSourceFiles(files);
  const copiedPaths: string[] = [];
  const imported: CaseDocumentManifestEntry[] = [];
  const newEntries: CaseDocumentManifestEntry[] = [];
  const queue = createIngestionQueue({ dataDir: input.dataDir });

  try {
    for (const file of preparedFiles) {
      const realSourceBeforeHash = await realpath(file.filePath);
      if (await isSymlink(file.filePath)) throw new Error("symlink source paths are not allowed");
      const sha256 = await hashFile(realSourceBeforeHash);
      const realSourceBeforeCopy = await realpath(file.filePath);
      if (realSourceBeforeCopy !== realSourceBeforeHash || (await isSymlink(file.filePath))) {
        throw new Error("source file changed during import");
      }

      const existing = manifest.documents.find((document) => document.sha256 === sha256);
      if (existing) {
        imported.push(existing);
        continue;
      }

      const storedPath = join(
        originalsDir(input.dataDir, input.caseId),
        file.safeRootName,
        sha256,
        file.safeRelativePath,
      );
      await mkdir(dirname(storedPath), { recursive: true });
      await assertRealPathInside(dirname(storedPath), originalsDir(input.dataDir, input.caseId), "originals");
      await assertNoLeafSymlink(storedPath);
      await encryptFileTo(realSourceBeforeCopy, storedPath);
      copiedPaths.push(storedPath);

      const now = new Date().toISOString();
      const entry: CaseDocumentManifestEntry = {
        id: sha256,
        caseId: input.caseId,
        originalName: basename(file.filePath),
        sourcePath: file.filePath,
        sourceRootName: file.rootName,
        sourceRelativePath: file.relativePath,
        storedPath,
        anythingLocation: null,
        sizeBytes: file.sizeBytes,
        sha256,
        status: "queued",
        createdAt: now,
        normalizedPath: null,
        normalizationEngine: null,
        metadataPath: null,
        error: null,
        indexedAt: null,
      };
      manifest.documents.push(entry);
      imported.push(entry);
      newEntries.push(entry);
      await logDocumentUpload(input.audit, { userId: input.userId, caseId: input.caseId });
    }

    const added: CaseDocumentManifestEntry[] = [];
    const updated = await updateCaseDocumentManifest(input.dataDir, input.caseId, (current) => {
      assignMissingPieceNumbers(current);
      for (const entry of newEntries) {
        if (current.documents.some((d) => d.sha256 === entry.sha256)) continue;
        entry.pieceNumber = maxPieceNumber(current) + 1;
        current.documents.push(entry);
        added.push(entry);
      }
    });
    refreshImported(imported, updated.documents);
    // Les jobs partent APRÈS l'écriture du manifeste : le worker retrouve l'entrée.
    for (const entry of added) {
      await queue.enqueue({
        documentId: entry.sha256,
        caseId: input.caseId,
        originalName: entry.originalName,
        sha256: entry.sha256,
        createdAt: entry.createdAt,
      });
    }
  } catch (error) {
    await Promise.allSettled(copiedPaths.map((p) => rm(p, { force: true })));
    throw error;
  }

  return { data: imported.map(toResponse) };
}

export async function listCaseDocuments(input: {
  caseId: string;
  cabinetId: string;
  dataDir: string;
  cases: CaseStore;
}): Promise<CaseDocumentListResponse> {
  await assertCaseExists(input.cases, input.caseId, input.cabinetId);
  await repairNormalizedPaths(input.dataDir, input.caseId);
  let manifest = await readCaseDocumentManifest(input.dataDir, input.caseId);
  // Migration paresseuse : un ancien manifeste sans numéros est numéroté une fois pour toutes.
  if (manifest.documents.some((d) => d.pieceNumber === undefined)) {
    manifest = await updateCaseDocumentManifest(input.dataDir, input.caseId, (current) => {
      assignMissingPieceNumbers(current);
    });
  }
  return { data: manifest.documents.map(toResponse) };
}

/**
 * Maximum number of characters returned by getCaseDocumentContent. Larger
 * documents are truncated to keep the reader responsive; the response flags
 * `truncated: true` so the UI can say so honestly.
 */
export const MAX_DOCUMENT_CONTENT_CHARS = 200_000;

export interface CaseDocumentContent {
  documentId: string;
  format: "markdown";
  content: string;
  truncated: boolean;
}

/**
 * Reads the REAL normalized markdown produced at import time (Docling /
 * pdftotext → Markdown), stored as a per-document sidecar referenced by the
 * manifest's `normalizedPath`. No fabrication: if the document has no
 * normalized sidecar yet (still queued/converting, or a legacy entry), the
 * content is an empty string and the caller surfaces an honest empty state.
 */
export async function getCaseDocumentContent(input: {
  caseId: string;
  cabinetId: string;
  documentId: string;
  dataDir: string;
  cases: CaseStore;
}): Promise<CaseDocumentContent> {
  await assertCaseExists(input.cases, input.caseId, input.cabinetId);
  await repairNormalizedPaths(input.dataDir, input.caseId);
  const manifest = await readCaseDocumentManifest(input.dataDir, input.caseId);
  const document = manifest.documents.find((entry) => entry.id === input.documentId);
  if (!document) throw new Error("case document not found");

  if (document.normalizedPath === null) {
    return { documentId: document.id, format: "markdown", content: "", truncated: false };
  }

  const root = normalizedDir(input.dataDir, input.caseId);
  if (!isPathInside(document.normalizedPath, root)) {
    throw new Error("invalid case document manifest");
  }

  let raw: string;
  try {
    raw = await readTextFileMaybeEncrypted(document.normalizedPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { documentId: document.id, format: "markdown", content: "", truncated: false };
    }
    throw error;
  }

  const truncated = raw.length > MAX_DOCUMENT_CONTENT_CHARS;
  const content = truncated ? raw.slice(0, MAX_DOCUMENT_CONTENT_CHARS) : raw;
  return { documentId: document.id, format: "markdown", content, truncated };
}

export async function removeCaseDocument(input: {
  caseId: string;
  cabinetId: string;
  documentId: string;
  dataDir: string;
  cases: CaseStore;
}): Promise<{ removed: true }> {
  await assertCaseExists(input.cases, input.caseId, input.cabinetId);
  const manifest = await readCaseDocumentManifest(input.dataDir, input.caseId);
  const document = manifest.documents.find((entry) => entry.id === input.documentId);
  if (!document) throw new Error("case document not found");

  await assertRealPathInside(dirname(document.storedPath), originalsDir(input.dataDir, input.caseId), "originals");
  await rm(document.storedPath, { force: true });
  await removeNormalizedArtifacts(input.dataDir, input.caseId, document);
  // Rendered pages of the viewer (encrypted, but still client content): purge.
  if (/^[a-f0-9]{64}$/.test(document.sha256)) {
    await rm(pageCacheDir(input.dataDir, input.caseId, document.sha256), { recursive: true, force: true });
  }
  await removeFromIndex(input.dataDir, input.caseId, document.id);
  await updateCaseDocumentManifest(input.dataDir, input.caseId, (current) => {
    current.documents = current.documents.filter((entry) => entry.id !== input.documentId);
  });
  return { removed: true };
}

/**
 * Re-queue a document for ingestion — recovers a "failed" doc OR a "stuck"
 * one (left mid-processing by an interrupted worker, e.g. an Ollama crash).
 * Resets the manifest entry to "queued" and re-enqueues the job; the caller
 * then fires the ingestion worker. Indexed documents are left untouched.
 */
export async function retryCaseDocument(input: {
  caseId: string;
  cabinetId: string;
  documentId: string;
  dataDir: string;
  cases: CaseStore;
}): Promise<{ requeued: boolean }> {
  await assertCaseExists(input.cases, input.caseId, input.cabinetId);
  const manifest = await readCaseDocumentManifest(input.dataDir, input.caseId);
  const idx = manifest.documents.findIndex((d) => d.id === input.documentId);
  if (idx === -1) throw new Error("case document not found");
  const doc = manifest.documents[idx]!;
  // Une pièce indexée n'est remise en file que si son aperçu (sidecar) manque.
  if (doc.status === "indexed" && (await hasReadableSidecar(input.dataDir, input.caseId, doc))) {
    return { requeued: false };
  }

  await updateCaseDocumentManifest(input.dataDir, input.caseId, (current) => {
    const i = current.documents.findIndex((d) => d.id === input.documentId);
    if (i !== -1) current.documents[i] = { ...current.documents[i]!, status: "queued", error: null };
  });

  const queue = createIngestionQueue({ dataDir: input.dataDir });
  const requeued = await queue.requeue(input.caseId, input.documentId);
  if (!requeued) {
    // No prior job row (e.g. legacy/sync import) — create one.
    await queue.enqueue({
      documentId: doc.id,
      caseId: input.caseId,
      originalName: doc.originalName,
      sha256: doc.sha256,
      createdAt: doc.createdAt,
    });
  }
  return { requeued: true };
}

async function hasReadableSidecar(
  dataDir: string,
  caseId: string,
  doc: CaseDocumentManifestEntry,
): Promise<boolean> {
  if (doc.normalizedPath === null || !isPathInside(doc.normalizedPath, normalizedDir(dataDir, caseId))) return false;
  try {
    return (await readTextFileMaybeEncrypted(doc.normalizedPath)).trim() !== "";
  } catch {
    return false;
  }
}

const ORIGINAL_CONTENT_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
};

/**
 * Resolve a document's ORIGINAL file (e.g. the PDF) as decrypted bytes, so it
 * can be streamed back for in-app viewing/annotation. The original is stored
 * encrypted at rest (E3); a legacy plaintext file is passed through unchanged.
 * Tenant-scoped + path checked (must live under the case's originals dir).
 */
export async function resolveCaseDocumentOriginal(input: {
  caseId: string;
  cabinetId: string;
  documentId: string;
  dataDir: string;
  cases: CaseStore;
}): Promise<{ bytes: Buffer; name: string; contentType: string }> {
  await assertCaseExists(input.cases, input.caseId, input.cabinetId);
  const manifest = await readCaseDocumentManifest(input.dataDir, input.caseId);
  const doc = manifest.documents.find((d) => d.id === input.documentId);
  if (!doc) throw new Error("case document not found");
  await assertRealPathInside(dirname(doc.storedPath), originalsDir(input.dataDir, input.caseId), "originals");
  const contentType = ORIGINAL_CONTENT_TYPES[extname(doc.originalName).toLowerCase()] ?? "application/octet-stream";
  const bytes = decryptIfNeeded(await readFile(doc.storedPath));
  return { bytes, name: doc.originalName, contentType };
}

async function assertCaseExists(cases: CaseStore, caseId: string, cabinetId: string): Promise<void> {
  const found = await cases.get({ id: caseId, cabinet_id: cabinetId });
  if (found === null) throw new Error("case not found");
}

async function expandSourcePaths(sourcePaths: string[]): Promise<Array<{ filePath: string; root: SourceRoot }>> {
  const files: Array<{ filePath: string; root: SourceRoot }> = [];
  for (const sourcePath of sourcePaths) {
    if (!isAbsolute(sourcePath)) throw new Error("source path must be absolute");
    const resolvedSourcePath = resolve(sourcePath);
    const sourceStat = await lstat(resolvedSourcePath);
    if (sourceStat.isSymbolicLink()) throw new Error("symlink source paths are not allowed");

    const root: SourceRoot = { rootPath: resolvedSourcePath, rootName: basename(resolvedSourcePath) };
    await collectFiles(resolvedSourcePath, root, files);
  }
  return files;
}

async function collectFiles(
  sourcePath: string,
  root: SourceRoot,
  files: Array<{ filePath: string; root: SourceRoot }>,
): Promise<void> {
  const sourceStat = await lstat(sourcePath);
  if (sourceStat.isSymbolicLink()) throw new Error("symlink source paths are not allowed");

  const name = basename(sourcePath);
  if (name.startsWith(".") || name === "node_modules") return;

  if (sourceStat.isDirectory()) {
    const entries = await readdir(sourcePath);
    for (const entry of entries) {
      await collectFiles(join(sourcePath, entry), root, files);
    }
    return;
  }
  if (sourceStat.isFile()) files.push({ filePath: sourcePath, root });
}

async function prepareSourceFiles(
  sources: Array<{ filePath: string; root: SourceRoot }>,
): Promise<PreparedSourceFile[]> {
  const prepared: PreparedSourceFile[] = [];
  for (const source of sources) {
    const fileStat = await lstat(source.filePath);
    if (fileStat.isSymbolicLink()) throw new Error("symlink source paths are not allowed");
    if (fileStat.size > MAX_DOCUMENT_BYTES) {
      throw new Error(`document exceeds 100MB cap: ${source.filePath}`);
    }
    assertSupported(source.filePath);
    const relativePath =
      source.root.rootPath === source.filePath
        ? basename(source.filePath)
        : relative(source.root.rootPath, source.filePath);
    prepared.push({
      filePath: source.filePath,
      rootPath: source.root.rootPath,
      rootName: source.root.rootName,
      relativePath,
      safeRootName: safePathSegment(source.root.rootName),
      safeRelativePath: safeRelativePath(relativePath),
      sizeBytes: fileStat.size,
    });
  }
  return prepared;
}

function safeRelativePath(relativePath: string): string {
  return relativePath
    .split(/[\\/]+/)
    .map((segment) => safePathSegment(segment, "Document"))
    .join("/");
}

function safePathSegment(value: string, fallback = "Documents"): string {
  const sanitized = value.replaceAll("\0", "").replaceAll("/", "_").replaceAll("\\", "_").trim();
  if (sanitized === "" || sanitized === "." || sanitized === "..") return fallback;
  return sanitized;
}

function assertSupported(filePath: string): void {
  const extension = extname(filePath).toLowerCase();
  if (!SUPPORTED_DOCUMENT_EXTENSIONS.has(extension)) {
    throw new Error(`unsupported document extension: ${extension || "(none)"}`);
  }
}

async function hashFile(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  await new Promise<void>((resolvePromise, reject) => {
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", resolvePromise);
  });
  return hash.digest("hex");
}

function normalizedDocumentDir(dataDir: string, caseId: string, sha256: string): string {
  return join(normalizedDir(dataDir, caseId), sha256);
}

function isPathInside(childPath: string, parentPath: string): boolean {
  return isPathInsideOrEqual(childPath, parentPath) && resolve(childPath) !== resolve(parentPath);
}

async function isSymlink(filePath: string): Promise<boolean> {
  return (await lstat(filePath)).isSymbolicLink();
}

async function assertRealPathInside(childDir: string, parentDir: string, storageName: "originals" | "normalized"): Promise<void> {
  const realChild = await realpath(childDir);
  const realParent = await realpath(parentDir);
  if (!isPathInside(realChild, realParent) && resolve(realChild) !== resolve(realParent)) {
    throw new Error(`case document storage path escaped ${storageName} directory`);
  }
}

async function assertNoLeafSymlink(path: string): Promise<void> {
  try {
    const stat = await lstat(path);
    if (stat.isSymbolicLink()) throw new Error("case document storage path escaped originals directory");
    if (!stat.isFile()) throw new Error("case document storage path is not a file");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
}

async function assertNoDirectoryLeafSymlink(path: string): Promise<void> {
  try {
    const stat = await lstat(path);
    if (stat.isSymbolicLink()) throw new Error("case document storage path escaped normalized directory");
    if (!stat.isDirectory()) throw new Error("case document storage path is not a directory");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
}

async function rollbackImport(
  copiedPaths: string[],
  createdNormalizedDirs: string[],
): Promise<void> {
  await Promise.allSettled([
    ...copiedPaths.map((path) => rm(path, { force: true })),
    ...createdNormalizedDirs.map((path) => rm(path, { force: true, recursive: true })),
  ]);
}

async function removeNormalizedArtifacts(
  dataDir: string,
  caseId: string,
  document: CaseDocumentManifestEntry,
): Promise<void> {
  const root = normalizedDir(dataDir, caseId);
  const normalizedPath = document.normalizedPath;
  const metadataPath = document.metadataPath;

  if (normalizedPath !== null && !isPathInside(normalizedPath, root)) {
    throw new Error("invalid case document manifest");
  }
  if (metadataPath !== null && !isPathInside(metadataPath, root)) {
    throw new Error("invalid case document manifest");
  }

  if (normalizedPath !== null) {
    const documentDir = dirname(normalizedPath);
    const metadataInSameDir = metadataPath === null || dirname(metadataPath) === documentDir;
    if (metadataInSameDir && basename(documentDir) === document.sha256 && isPathInside(documentDir, root)) {
      await assertRealPathInside(documentDir, root, "normalized");
      await rm(documentDir, { force: true, recursive: true });
      return;
    }
  }

  const sidecars = [normalizedPath, metadataPath].filter((path): path is string => path !== null);
  for (const path of sidecars) {
    await rm(path, { force: true });
  }
}

async function indexNewEntries(dataDir: string, caseId: string, entries: CaseDocumentManifestEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const retrieval = createCaseRetrieval({ dataDir });
  try {
    for (const entry of entries) {
      if (entry.normalizedPath === null) continue;
      const markdown = await readTextFileMaybeEncrypted(entry.normalizedPath);
      const blocks = blocksFromMarkdown(entry.sha256, markdown);
      const chunks = chunkDocument({
        documentId: entry.sha256,
        caseId,
        sourceRootName: entry.sourceRootName,
        sourceRelativePath: entry.sourceRelativePath,
        blocks,
        sha256: entry.sha256,
      });
      if (chunks.length > 0) {
        await retrieval.upsertChunks(caseId, chunks);
      }
    }
  } finally {
    retrieval.close();
  }
}

async function removeFromIndex(dataDir: string, caseId: string, documentId: string): Promise<void> {
  const retrieval = createCaseRetrieval({ dataDir });
  try {
    await retrieval.removeDocument(caseId, documentId); // FTS5
  } finally {
    retrieval.close();
  }
  // Les vecteurs sont écrits par une instance séparée (worker/backfill) et ne
  // sont donc PAS purgés via createCaseRetrieval (retriever null ici). Sans cette
  // ligne, les vecteurs d'une pièce supprimée survivent et remontent encore dans
  // les réponses (fuite grave en juridique). Purge directe, sans Ollama.
  await removeDocumentVectors(dataDir, documentId);
}

/**
 * Les entrées de l'import viennent d'une lecture antérieure au verrou : on les remplace
 * par celles du manifeste écrit, qui portent le numéro attribué.
 */
function refreshImported(imported: CaseDocumentManifestEntry[], current: CaseDocumentManifestEntry[]): void {
  for (let i = 0; i < imported.length; i += 1) {
    const fresh = current.find((d) => d.id === imported[i]!.id);
    if (fresh) imported[i] = fresh;
  }
}

export function toResponse(entry: CaseDocumentManifestEntry): CaseDocumentSummary {
  return {
    id: entry.id,
    case_id: entry.caseId,
    name: entry.originalName,
    size_bytes: entry.sizeBytes,
    sha256: entry.sha256,
    status: entry.status,
    created_at: entry.createdAt,
    source_root_name: entry.sourceRootName,
    source_relative_path: entry.sourceRelativePath,
    normalized_path: entry.normalizedPath,
    normalization_engine: entry.normalizationEngine,
    metadata_path: entry.metadataPath,
    error: entry.error,
    indexed_at: entry.indexedAt,
    chunk_count: entry.chunkCount ?? null,
    piece_number: entry.pieceNumber ?? 0,
    piece_label: pieceLabelOf(entry),
  };
}

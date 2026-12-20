import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";

import { decryptIfNeeded, encryptBytes } from "./file-crypto.js";
import type { CaseDocumentStatus } from "../types.js";

export interface CaseDocumentManifestEntry {
  id: string;
  caseId: string;
  originalName: string;
  sourcePath: string;
  sourceRootName: string;
  sourceRelativePath: string;
  storedPath: string;
  anythingLocation: string | null;
  sizeBytes: number;
  sha256: string;
  status: CaseDocumentStatus;
  createdAt: string;
  normalizedPath: string | null;
  normalizationEngine: string | null;
  metadataPath: string | null;
  /** Failure reason when status === "failed" (else null). */
  error: string | null;
  /** ISO timestamp when the document finished indexing (else null). */
  indexedAt: string | null;
  /**
   * Passages de texte trouvés à l'indexation. 0 = aucun texte lisible (scan sans
   * OCR utile, fichier vide). Absent/null = inconnu (anciens manifestes).
   */
  chunkCount?: number | null;
  /**
   * Numéro de pièce dans l'affaire (1, 2, 3…), attribué sous le verrou du manifeste.
   * Absent sur les anciens manifestes : numérotés paresseusement à la prochaine lecture
   * de la liste (`assignMissingPieceNumbers`). Jamais renuméroté implicitement.
   */
  pieceNumber?: number;
  /** Intitulé choisi par l'avocat. Absent = nom du fichier sans extension. */
  pieceLabel?: string;
}

export interface CaseDocumentManifest {
  documents: CaseDocumentManifestEntry[];
}

/** Intitulé affiché d'une pièce : celui saisi, sinon le nom du fichier sans extension. */
export function pieceLabelOf(entry: Pick<CaseDocumentManifestEntry, "originalName" | "pieceLabel">): string {
  if (entry.pieceLabel) return entry.pieceLabel;
  const dot = entry.originalName.lastIndexOf(".");
  return dot > 0 ? entry.originalName.slice(0, dot) : entry.originalName;
}

/**
 * Numérote 1..n, dans l'ordre du tableau, les pièces qui n'ont pas de numéro (anciens
 * manifestes), à la suite du plus grand numéro déjà attribué. À appeler sous le verrou.
 * Renvoie true si le manifeste a changé.
 */
export function assignMissingPieceNumbers(manifest: CaseDocumentManifest): boolean {
  let next = maxPieceNumber(manifest) + 1;
  let changed = false;
  for (const entry of manifest.documents) {
    if (entry.pieceNumber !== undefined) continue;
    entry.pieceNumber = next;
    next += 1;
    changed = true;
  }
  return changed;
}

export function maxPieceNumber(manifest: CaseDocumentManifest): number {
  return manifest.documents.reduce((max, d) => Math.max(max, d.pieceNumber ?? 0), 0);
}

export function caseDocumentsRoot(dataDir: string, caseId: string): string {
  return join(dataDir, "case-documents", caseId);
}

export function originalsDir(dataDir: string, caseId: string): string {
  return join(caseDocumentsRoot(dataDir, caseId), "originals");
}

export function normalizedDir(dataDir: string, caseId: string): string {
  return join(caseDocumentsRoot(dataDir, caseId), "normalized");
}

export function manifestPath(dataDir: string, caseId: string): string {
  return join(caseDocumentsRoot(dataDir, caseId), "manifest.json");
}

export async function readCaseDocumentManifest(dataDir: string, caseId: string): Promise<CaseDocumentManifest> {
  try {
    // Read as bytes and decrypt if encrypted; a legacy plaintext manifest passes
    // through unchanged (and is re-encrypted on the next write).
    const raw = await readFile(manifestPath(dataDir, caseId));
    return parseManifest(
      decryptIfNeeded(raw).toString("utf8"),
      originalsDir(dataDir, caseId),
      normalizedDir(dataDir, caseId),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { documents: [] };
    throw error;
  }
}

export async function writeCaseDocumentManifest(
  dataDir: string,
  caseId: string,
  manifest: CaseDocumentManifest,
): Promise<void> {
  const dir = caseDocumentsRoot(dataDir, caseId);
  await mkdir(dir, { recursive: true });
  const path = manifestPath(dataDir, caseId);
  const tempPath = join(dir, `.manifest.json.${process.pid}.${Date.now()}.tmp`);
  // Encrypted at rest: the manifest leaks document filenames + the lawyer's local
  // source paths otherwise (secret professionnel).
  const json = `${JSON.stringify(manifest, null, 2)}\n`;
  await writeFile(tempPath, encryptBytes(Buffer.from(json, "utf8")));
  await rename(tempPath, path);
}

// Verrou par affaire (chaîne de promesses) : toute lecture-modification-écriture
// du manifeste d'une affaire passe par ici, sinon deux écritures concurrentes
// s'écrasent (course d'écriture, §5 du diagnostic).
const manifestLocks = new Map<string, Promise<unknown>>();

export function withCaseManifestLock<T>(caseId: string, fn: () => Promise<T>): Promise<T> {
  const previous = manifestLocks.get(caseId) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  const tail = run.catch(() => {});
  manifestLocks.set(caseId, tail);
  void tail.then(() => {
    if (manifestLocks.get(caseId) === tail) manifestLocks.delete(caseId);
  });
  return run;
}

export function updateCaseDocumentManifest(
  dataDir: string,
  caseId: string,
  mutate: (manifest: CaseDocumentManifest) => void,
): Promise<CaseDocumentManifest> {
  return withCaseManifestLock(caseId, async () => {
    const manifest = await readCaseDocumentManifest(dataDir, caseId);
    mutate(manifest);
    await writeCaseDocumentManifest(dataDir, caseId, manifest);
    return manifest;
  });
}

/**
 * Recâble `normalizedPath` quand une pièce est indexée mais que son chemin a été
 * perdu (ancienne course d'écriture) alors que le sidecar normalisé existe.
 */
export async function repairNormalizedPaths(dataDir: string, caseId: string): Promise<number> {
  const current = await readCaseDocumentManifest(dataDir, caseId);
  const sidecar = (sha: string) => join(normalizedDir(dataDir, caseId), sha, `${sha}.md`);
  const exists = async (path: string) => access(path).then(() => true, () => false);
  const broken = current.documents.filter((d) => d.status === "indexed" && d.normalizedPath === null);
  if (broken.length === 0) return 0;
  const found = new Set<string>();
  for (const d of broken) if (await exists(sidecar(d.sha256))) found.add(d.id);
  if (found.size === 0) return 0;
  let repaired = 0;
  await updateCaseDocumentManifest(dataDir, caseId, (manifest) => {
    for (const d of manifest.documents) {
      if (found.has(d.id) && d.status === "indexed" && d.normalizedPath === null) {
        d.normalizedPath = sidecar(d.sha256);
        repaired += 1;
      }
    }
  });
  return repaired;
}

export function isPathInsideOrEqual(childPath: string, parentPath: string): boolean {
  const diff = relative(resolve(parentPath), resolve(childPath));
  return diff === "" || (!diff.startsWith("..") && !isAbsolute(diff));
}

function parseManifest(
  contents: string,
  expectedOriginalsDir: string,
  expectedNormalizedDir: string,
): CaseDocumentManifest {
  const parsed = JSON.parse(contents) as unknown;
  if (!isRecord(parsed) || !Array.isArray(parsed.documents)) {
    throw new Error("invalid case document manifest");
  }

  const documents = parsed.documents.map((entry) =>
    parseManifestEntry(entry, expectedOriginalsDir, expectedNormalizedDir),
  );
  return { documents };
}

function parseManifestEntry(
  entry: unknown,
  expectedOriginalsDir: string,
  expectedNormalizedDir: string,
): CaseDocumentManifestEntry {
  if (!isRecord(entry)) throw new Error("invalid case document manifest");

  const rawStatus = readString(entry, "status");
  const validStatuses = new Set(["queued", "converting", "chunking", "indexing", "indexed", "failed", "cancelled"]);
  if (!validStatuses.has(rawStatus)) throw new Error("invalid case document manifest");
  const status = rawStatus as CaseDocumentStatus;

  const document = {
    id: readString(entry, "id"),
    caseId: readString(entry, "caseId"),
    originalName: readString(entry, "originalName"),
    sourcePath: readString(entry, "sourcePath"),
    sourceRootName: readStringOrDefault(entry, "sourceRootName", readString(entry, "originalName")),
    sourceRelativePath: readStringOrDefault(entry, "sourceRelativePath", readString(entry, "originalName")),
    storedPath: readString(entry, "storedPath"),
    anythingLocation: readNullableString(entry, "anythingLocation"),
    sizeBytes: readNumber(entry, "sizeBytes"),
    sha256: readString(entry, "sha256"),
    status,
    createdAt: readString(entry, "createdAt"),
    normalizedPath: readNullableString(entry, "normalizedPath"),
    normalizationEngine: readNullableString(entry, "normalizationEngine"),
    metadataPath: readNullableString(entry, "metadataPath"),
    // Optional fields — absent on legacy manifests.
    error: typeof entry.error === "string" ? entry.error : null,
    indexedAt: typeof entry.indexedAt === "string" ? entry.indexedAt : null,
    chunkCount: typeof entry.chunkCount === "number" ? entry.chunkCount : null,
    ...(typeof entry.pieceNumber === "number" && Number.isInteger(entry.pieceNumber) && entry.pieceNumber >= 1
      ? { pieceNumber: entry.pieceNumber }
      : {}),
    ...(typeof entry.pieceLabel === "string" && entry.pieceLabel.length > 0 ? { pieceLabel: entry.pieceLabel } : {}),
  };

  if (!isAbsolute(document.sourcePath) || !isAbsolute(document.storedPath)) {
    throw new Error("invalid case document manifest");
  }
  if (!isPathInside(document.storedPath, expectedOriginalsDir)) {
    throw new Error("invalid case document manifest");
  }
  if (document.normalizedPath !== null && !isPathInside(document.normalizedPath, expectedNormalizedDir)) {
    throw new Error("invalid case document manifest");
  }
  if (document.metadataPath !== null && !isPathInside(document.metadataPath, expectedNormalizedDir)) {
    throw new Error("invalid case document manifest");
  }
  if (document.anythingLocation !== null && hasUnsafeAnythingLocation(document.anythingLocation)) {
    throw new Error("invalid case document manifest");
  }
  if (!/^[a-f0-9]{64}$/.test(document.sha256)) throw new Error("invalid case document manifest");
  if (Number.isNaN(Date.parse(document.createdAt))) throw new Error("invalid case document manifest");

  return document;
}

function hasUnsafeAnythingLocation(location: string): boolean {
  return location.includes("..") || location.startsWith("/") || location.includes("\\");
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string" || value.length === 0) throw new Error("invalid case document manifest");
  return value;
}

function readStringOrDefault(record: Record<string, unknown>, key: string, fallback: string): string {
  if (!(key in record)) return fallback;
  return readString(record, key);
}

function readNullableString(record: Record<string, unknown>, key: string): string | null {
  if (!(key in record)) return null;
  const value = record[key];
  if (value === null) return null;
  if (typeof value !== "string" || value.length === 0) throw new Error("invalid case document manifest");
  return value;
}

function readNumber(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error("invalid case document manifest");
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPathInside(childPath: string, parentPath: string): boolean {
  return isPathInsideOrEqual(childPath, parentPath) && resolve(childPath) !== resolve(parentPath);
}

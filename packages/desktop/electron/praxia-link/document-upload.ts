import { readFile, lstat, readdir } from "node:fs/promises";
import { basename, isAbsolute, join, resolve } from "node:path";

function resolveLinkNetFetch(): typeof globalThis.fetch {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { net } = require("electron") as { net?: { fetch?: typeof globalThis.fetch } };
    if (typeof net?.fetch === "function") {
      return net.fetch.bind(net);
    }
  } catch {
    // Vitest / non-Electron contexts fall back to global fetch.
  }
  return globalThis.fetch;
}

const linkNetFetch = resolveLinkNetFetch();

export class ClientDocumentUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClientDocumentUploadError";
  }
}

export interface UploadCaseDocumentInput {
  hostUrl: string;
  deviceToken: string;
  caseId: string;
  filePath: string;
  fetch?: typeof globalThis.fetch;
}

export interface UploadCaseDocumentsFromPathsInput {
  hostUrl: string;
  deviceToken: string;
  caseId: string;
  paths: readonly string[];
  fetch?: typeof globalThis.fetch;
}

export async function uploadCaseDocumentToHost(input: UploadCaseDocumentInput): Promise<void> {
  const fetchFn = input.fetch ?? linkNetFetch;
  const bytes = await readFile(input.filePath);
  const filename = basename(input.filePath);
  const baseUrl = input.hostUrl.replace(/\/+$/, "");
  const url = `${baseUrl}/v1/cases/${encodeURIComponent(input.caseId)}/documents/upload`;

  const response = await fetchFn(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${input.deviceToken}`,
      "Content-Type": "application/octet-stream",
      "X-Praxia-Filename": encodeURIComponent(filename),
    },
    body: bytes,
  });

  if (!response.ok) {
    throw new ClientDocumentUploadError(
      `Upload échoué pour « ${filename} » (HTTP ${response.status})`,
    );
  }

  const body = (await response.json()) as { data?: unknown };
  if (!Array.isArray(body.data)) {
    throw new ClientDocumentUploadError(`Réponse upload invalide pour « ${filename} »`);
  }
}

async function collectFilesFromPath(sourcePath: string, files: string[]): Promise<void> {
  const resolved = resolve(sourcePath);
  const stat = await lstat(resolved);
  if (stat.isSymbolicLink()) {
    throw new ClientDocumentUploadError("Les liens symboliques ne sont pas autorisés");
  }

  const name = basename(resolved);
  if (name.startsWith(".") || name === "node_modules") return;

  if (stat.isDirectory()) {
    const entries = await readdir(resolved);
    for (const entry of entries) {
      await collectFilesFromPath(join(resolved, entry), files);
    }
    return;
  }

  if (stat.isFile()) {
    files.push(resolved);
  }
}

export async function collectUploadFilesFromPaths(paths: readonly string[]): Promise<string[]> {
  const files: string[] = [];
  for (const sourcePath of paths) {
    if (!isAbsolute(sourcePath)) {
      throw new ClientDocumentUploadError("Le chemin source doit être absolu");
    }
    await collectFilesFromPath(resolve(sourcePath), files);
  }
  if (files.length === 0) {
    throw new ClientDocumentUploadError("Aucun fichier importable sélectionné");
  }
  return files;
}

export async function uploadCaseDocumentsFromPaths(
  input: UploadCaseDocumentsFromPathsInput,
): Promise<{ uploadedCount: number }> {
  const files = await collectUploadFilesFromPaths(input.paths);
  for (const filePath of files) {
    await uploadCaseDocumentToHost({
      hostUrl: input.hostUrl,
      deviceToken: input.deviceToken,
      caseId: input.caseId,
      filePath,
      ...(input.fetch ? { fetch: input.fetch } : {}),
    });
  }
  return { uploadedCount: files.length };
}

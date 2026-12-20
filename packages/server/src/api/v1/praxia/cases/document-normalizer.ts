import { basename, extname } from "node:path";

import { convertDocument } from "./document-converter.js";
import { resolveDocumentRuntime } from "./document-runtime.js";
import { withDecryptedTempFile } from "./file-crypto.js";

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  failedByLimit?: boolean;
}

export type RunCommand = (command: string, args: string[]) => Promise<CommandResult>;

export interface NormalizedDocument {
  markdownPath: string;
  metadataPath: string | null;
  engine: string;
}

const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_OUTPUT_BYTES = 10 * 1024 * 1024;

export async function normalizeDocument(input: {
  originalPath: string;
  normalizedDir: string;
  baseName: string;
  runCommand?: RunCommand;
  commandTimeoutMs?: number;
  maxOutputBytes?: number;
}): Promise<NormalizedDocument> {
  validateBaseName(input.baseName);
  const runtime = resolveDocumentRuntime(null, process.env);
  // The original is encrypted at rest (E3); external converters (Docling,
  // Tesseract, poppler) read a real file by path, so decrypt to a short-lived
  // temp file — keeping the extension so engine routing still works.
  const displayName = basename(input.originalPath);
  return withDecryptedTempFile(input.originalPath, extname(input.originalPath), (plaintextPath) =>
    convertDocument({
      originalPath: plaintextPath,
      normalizedDir: input.normalizedDir,
      baseName: input.baseName,
      displayName,
      runtime,
      ...(input.runCommand ? { runCommand: input.runCommand } : {}),
      limits: {
        timeoutMs: input.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS,
        maxOutputBytes: input.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES,
      },
    }),
  );
}

function validateBaseName(baseName: string): void {
  if (baseName === "." || baseName === ".." || !/^[A-Za-z0-9._-]+$/.test(baseName)) {
    throw new Error("invalid document baseName: expected a safe filename stem");
  }
}

import { existsSync } from "node:fs";
import path from "node:path";

const DOCUMENT_TOOLS = [
  ["PRAXIA_DOCLING_BIN", "docling"],
  ["PRAXIA_MARKITDOWN_BIN", "markitdown"],
  ["PRAXIA_PDFTOTEXT_BIN", "pdftotext"],
] as const;

export function resolveDocumentRuntimeEnv(input: {
  isPackaged: boolean;
  resourcesPath: string;
  desktopRoot: string;
  env: NodeJS.ProcessEnv;
}): NodeJS.ProcessEnv {
  const resourcesRoot = input.isPackaged
    ? input.resourcesPath
    : path.join(input.desktopRoot, "resources");
  const result: NodeJS.ProcessEnv = {};

  for (const [envKey, toolName] of DOCUMENT_TOOLS) {
    const fromEnv = input.env[envKey]?.trim();
    if (fromEnv) {
      result[envKey] = fromEnv;
      continue;
    }

    const candidate = path.join(resourcesRoot, "document-tools", "bin", toolName);
    if (existsSync(candidate)) {
      result[envKey] = candidate;
    }
  }

  return result;
}

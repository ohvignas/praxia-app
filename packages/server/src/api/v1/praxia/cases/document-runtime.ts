import { access } from "node:fs/promises";
import { join } from "node:path";

export interface DocumentRuntime {
  doclingBin: string | null;
  markitdownBin: string | null;
  pdftotextBin: string | null;
  /** pdftoppm (poppler) — rasterizes PDF pages to PNG for OCR of scanned PDFs. */
  pdftoppmBin: string | null;
  /** tesseract — OCR engine applied to the rasterized pages. */
  tesseractBin: string | null;
}

export function resolveDocumentRuntime(
  resourcesPath: string | null,
  env: NodeJS.ProcessEnv,
): DocumentRuntime {
  return {
    doclingBin: resolveOne("docling", "PRAXIA_DOCLING_BIN", resourcesPath, env),
    markitdownBin: resolveOne("markitdown", "PRAXIA_MARKITDOWN_BIN", resourcesPath, env),
    pdftotextBin: resolveOne("pdftotext", "PRAXIA_PDFTOTEXT_BIN", resourcesPath, env),
    pdftoppmBin: resolveOne("pdftoppm", "PRAXIA_PDFTOPPM_BIN", resourcesPath, env),
    tesseractBin: resolveOne("tesseract", "PRAXIA_TESSERACT_BIN", resourcesPath, env),
  };
}

function resolveOne(
  name: string,
  envKey: string,
  resourcesPath: string | null,
  env: NodeJS.ProcessEnv,
): string | null {
  const fromEnv = env[envKey]?.trim();
  if (fromEnv) return fromEnv;

  if (resourcesPath) {
    return join(resourcesPath, "document-tools", "bin", name);
  }

  return name;
}

export async function checkDocumentRuntimeHealth(runtime: DocumentRuntime): Promise<{
  docling: boolean;
  markitdown: boolean;
  pdftotext: boolean;
}> {
  const [docling, markitdown, pdftotext] = await Promise.all([
    runtime.doclingBin ? fileAccessible(runtime.doclingBin) : Promise.resolve(false),
    runtime.markitdownBin ? fileAccessible(runtime.markitdownBin) : Promise.resolve(false),
    runtime.pdftotextBin ? fileAccessible(runtime.pdftotextBin) : Promise.resolve(false),
  ]);
  return { docling, markitdown, pdftotext };
}

async function fileAccessible(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

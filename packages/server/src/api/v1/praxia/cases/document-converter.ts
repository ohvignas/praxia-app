import { spawn } from "node:child_process";
import { access, readdir, readFile, rename, rm } from "node:fs/promises";
import { basename, extname, join } from "node:path";

import { encryptFileInPlace, makePlaintextTempDir, writeEncryptedTextFile } from "./file-crypto.js";
import type { CommandResult, RunCommand, NormalizedDocument } from "./document-normalizer.js";
import type { DocumentRuntime } from "./document-runtime.js";
import { toolEnv } from "./tool-env.js";

const TEXT_EXTENSIONS = new Set([".txt", ".csv", ".json"]);

// `.pdf` est traité à part (pdftotext d'abord, Docling en repli — voir plus bas).
const DOCLING_EXTENSIONS = new Set([
  ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".rtf",
  ".png", ".jpg", ".jpeg", ".webp",
]);

const MARKITDOWN_EXTENSIONS = new Set([
  ".eml", ".msg", ".html", ".htm", ".epub",
  ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx",
]);

const DEFAULT_LIMITS = { timeoutMs: 120_000, maxOutputBytes: 10 * 1024 * 1024 };

// Seuil de texte « dense » pour un PDF : une attestation d'un paragraphe passe,
// une page scannée donne ~0 caractère. En dessous, on suspecte un scan ou une
// mise en page exotique et on repasse par Docling.
const PDF_DENSE_TEXT_MIN_CHARS = 200;

export type ConversionEngine = "docling" | "markitdown" | "pdftotext-layout" | "ocrmypdf" | "markdown-direct" | "text-direct";

export async function convertDocument(input: {
  originalPath: string;
  normalizedDir: string;
  baseName: string;
  runtime: DocumentRuntime;
  runCommand?: RunCommand;
  limits?: { timeoutMs: number; maxOutputBytes: number };
  /**
   * Display name for the document title. When the original is decrypted to a
   * temp file (E3), `originalPath` points at the temp (e.g. `original.txt`), so
   * the caller passes the real filename to keep the title honest.
   */
  displayName?: string;
}): Promise<NormalizedDocument> {
  const limits = input.limits ?? DEFAULT_LIMITS;
  const runCommand = input.runCommand ?? defaultRunCommand;
  const ext = extname(input.originalPath).toLowerCase();
  const displayName = input.displayName ?? basename(input.originalPath);
  const markdownPath = join(input.normalizedDir, `${input.baseName}.md`);
  const metadataPath = join(input.normalizedDir, `${input.baseName}.json`);
  // Outils lancés qui ont échoué : cités dans l'erreur finale (jamais leur sortie, qui peut contenir un chemin).
  const toolFailures: string[] = [];
  const noteFailure = (tool: string, r: CommandResult): void => {
    if (r.failedByLimit) toolFailures.push(`${tool} (délai ou taille dépassés)`);
    else if (r.exitCode !== 0) toolFailures.push(`${tool} (code ${r.exitCode})`);
  };

  if (ext === ".md") {
    await writeEncryptedTextFile(markdownPath, await readFile(input.originalPath, "utf8"));
    return { markdownPath, metadataPath: null, engine: "markdown-direct" };
  }

  if (TEXT_EXTENSIONS.has(ext)) {
    const text = await readFile(input.originalPath, "utf8");
    await writeEncryptedTextFile(markdownPath, `# ${displayName}\n\n${text.trim()}\n`);
    return { markdownPath, metadataPath: null, engine: "text-direct" };
  }

  // PDF : pdftotext d'abord — un PDF à texte natif s'extrait en <1 s, là où
  // Docling (ML, CPU) prend de 30 s à plusieurs minutes. Docling ne sert que
  // de repli (pas de couche texte, texte clairsemé, pdftotext indisponible).
  if (ext === ".pdf") {
    let sniff: CommandResult | null = null;
    if (input.runtime.pdftotextBin) {
      sniff = await runWithLimits(runCommand, input.runtime.pdftotextBin, [
        "-layout", input.originalPath, "-",
      ], limits);

      if (sniff.failedByLimit) {
        throw new Error(
          `Conversion interrompue : « ${basename(input.originalPath)} » est trop volumineux ou trop lent (limite de temps/taille atteinte).`,
        );
      }
      // Texte dense → PDF à texte natif, on garde l'extraction telle quelle.
      if (sniff.exitCode === 0 && sniff.stdout.trim().length >= PDF_DENSE_TEXT_MIN_CHARS) {
        await writeEncryptedTextFile(markdownPath, sniff.stdout);
        return { markdownPath, metadataPath: null, engine: "pdftotext-layout" };
      }
    }

    if (input.runtime.doclingBin) {
      const result = await runWithLimits(runCommand, input.runtime.doclingBin, [
        input.originalPath, "--to", "md", "--to", "json", "--no-tables", "--device", "cpu", "--output", input.normalizedDir,
      ], limits);

      noteFailure("docling", result);
      if (!result.failedByLimit && result.exitCode === 0) {
        // Docling names its output after the INPUT filename stem, not our sha256
        // baseName — adopt the produced .md/.json under the expected names.
        await adoptDoclingOutput(input.normalizedDir, markdownPath, metadataPath);
        if ((await fileExists(markdownPath)) && (await fileExists(metadataPath))) {
          // Docling writes the .md/.json in cleartext — encrypt them at rest.
          await encryptFileInPlace(markdownPath);
          await encryptFileInPlace(metadataPath);
          return { markdownPath, metadataPath, engine: "docling" };
        }
      }
    }

    if (sniff) {
      // Docling a échoué : on réutilise le peu de texte déjà extrait par le
      // sniff plutôt que de relancer pdftotext.
      if (sniff.exitCode === 0 && sniff.stdout.trim().length > 0) {
        await writeEncryptedTextFile(markdownPath, sniff.stdout);
        return { markdownPath, metadataPath: null, engine: "pdftotext-layout" };
      }

      // No text layer → the PDF is scanned (image). OCR it: rasterize each page
      // with pdftoppm, run Tesseract on every page, concatenate the text.
      if (input.runtime.pdftoppmBin && input.runtime.tesseractBin) {
        const text = await ocrScannedPdf(
          runCommand,
          input.runtime.pdftoppmBin,
          input.runtime.tesseractBin,
          input.originalPath,
          input.baseName,
          limits,
        );
        if (text.trim().length > 0) {
          await writeEncryptedTextFile(markdownPath, text);
          return { markdownPath, metadataPath: null, engine: "ocr-tesseract" };
        }
        throw new Error(
          `OCR sans résultat : « ${basename(input.originalPath)} » est un PDF scanné dont l'OCR n'a extrait aucun texte (illisible ou vierge).`,
        );
      }

      throw new Error(
        `Aucun texte extrait : « ${basename(input.originalPath)} » est un PDF scanné (image). OCR non disponible (pdftoppm/tesseract non installés).`,
      );
    }
    // Ni pdftotext ni Docling disponibles/aboutis → erreur générique ci-dessous.
  }

  if (DOCLING_EXTENSIONS.has(ext) && input.runtime.doclingBin) {
    const result = await runWithLimits(runCommand, input.runtime.doclingBin, [
      input.originalPath, "--to", "md", "--to", "json", "--no-tables", "--device", "cpu", "--output", input.normalizedDir,
    ], limits);

    noteFailure("docling", result);
    if (!result.failedByLimit && result.exitCode === 0) {
      // Docling names its output after the INPUT filename stem, not our sha256
      // baseName — adopt the produced .md/.json under the expected names.
      await adoptDoclingOutput(input.normalizedDir, markdownPath, metadataPath);
      if ((await fileExists(markdownPath)) && (await fileExists(metadataPath))) {
        // Docling writes the .md/.json in cleartext — encrypt them at rest.
        await encryptFileInPlace(markdownPath);
        await encryptFileInPlace(metadataPath);
        return { markdownPath, metadataPath, engine: "docling" };
      }
    }
  }

  if (MARKITDOWN_EXTENSIONS.has(ext) && input.runtime.markitdownBin) {
    const result = await runWithLimits(runCommand, input.runtime.markitdownBin, [
      input.originalPath,
    ], limits);

    noteFailure("markitdown", result);
    if (!result.failedByLimit && result.exitCode === 0 && result.stdout.trim().length > 0) {
      await writeEncryptedTextFile(markdownPath, result.stdout);
      return { markdownPath, metadataPath: null, engine: "markitdown" };
    }
  }

  // Un outil a été lancé et a échoué : le dire, plutôt que « format non pris en charge ».
  if (toolFailures.length > 0) {
    throw new Error(
      `La conversion de « ${displayName} » a échoué : ${toolFailures.join(", ")}. Le document n'a pas été lu ; réessayez, ou importez-le dans un autre format.`,
    );
  }
  throw new Error(
    `Format non pris en charge ou aucun moteur de conversion disponible pour « ${basename(input.originalPath)} ».`,
  );
}

async function fileExists(path: string): Promise<boolean> {
  try { await access(path); return true; } catch { return false; }
}

const MAX_OCR_PAGES = 60;

/**
 * OCR a scanned PDF: rasterize pages with pdftoppm (200 DPI PNG), run Tesseract
 * (fra+eng) on each page, concatenate. Pages beyond MAX_OCR_PAGES are skipped
 * (noted in the output). Pages are rasterized in a short-lived temp dir outside
 * the data root and deleted in every case (success, render failure, OCR error).
 */
async function ocrScannedPdf(
  runCommand: RunCommand,
  pdftoppmBin: string,
  tesseractBin: string,
  pdfPath: string,
  baseName: string,
  limits: { timeoutMs: number; maxOutputBytes: number },
): Promise<string> {
  const ocrLimits = {
    timeoutMs: Math.max(limits.timeoutMs, 600_000),
    maxOutputBytes: limits.maxOutputBytes,
  };
  const prefix = `${baseName}-ocrpg`;
  const outDir = await makePlaintextTempDir();
  try {
    const render = await runWithLimits(runCommand, pdftoppmBin, [
      "-png", "-r", "200", "-f", "1", "-l", String(MAX_OCR_PAGES), pdfPath, join(outDir, prefix),
    ], ocrLimits);
    if (render.failedByLimit || render.exitCode !== 0) return "";

    const pages = (await readdir(outDir))
      .filter((f) => f.startsWith(`${prefix}-`) && f.toLowerCase().endsWith(".png"))
      .sort();

    // Pool borné : au plus 3 Tesseract en parallèle (sous-processus), ordre des
    // pages préservé via l'index.
    const byPage: string[] = new Array<string>(pages.length).fill("");
    let next = 0;
    async function ocrWorker(): Promise<void> {
      while (next < pages.length) {
        const i = next;
        next += 1;
        const png = join(outDir, pages[i]!);
        const res = await runWithLimits(runCommand, tesseractBin, [png, "stdout", "-l", "fra+eng"], ocrLimits);
        const pageText = res.exitCode === 0 ? res.stdout.trim() : "";
        if (pageText) byPage[i] = `## Page ${i + 1}\n\n${pageText}`;
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(3, pages.length) }, () => ocrWorker()),
    );
    const parts = byPage.filter((p) => p.length > 0);
    if (parts.length === 0) return "";
    let out = `# ${basename(pdfPath)} (OCR)\n\n${parts.join("\n\n")}\n`;
    if (pages.length >= MAX_OCR_PAGES) {
      out += `\n\n_(OCR limité aux ${MAX_OCR_PAGES} premières pages.)_\n`;
    }
    return out;
  } finally {
    await rm(outDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Docling writes `<input-stem>.md` / `<input-stem>.json` into the output dir.
 * Our pipeline expects them under the sha256 baseName, so rename whatever
 * .md/.json Docling produced (the output dir is per-document, so it only
 * contains this run's files) to the expected paths.
 */
async function adoptDoclingOutput(
  dir: string,
  markdownPath: string,
  metadataPath: string,
): Promise<void> {
  if ((await fileExists(markdownPath)) && (await fileExists(metadataPath))) return;
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return;
  }
  const md = entries.find((f) => f.toLowerCase().endsWith(".md"));
  const json = entries.find((f) => f.toLowerCase().endsWith(".json"));
  if (md && join(dir, md) !== markdownPath) {
    await rename(join(dir, md), markdownPath).catch(() => {});
  }
  if (json && join(dir, json) !== metadataPath) {
    await rename(join(dir, json), metadataPath).catch(() => {});
  }
}

async function runWithLimits(
  runCommand: RunCommand,
  command: string,
  args: string[],
  limits: { timeoutMs: number; maxOutputBytes: number },
): Promise<CommandResult> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<CommandResult>((resolve) => {
    timer = setTimeout(() => {
      resolve({ exitCode: 124, stdout: "", stderr: "converter timed out", failedByLimit: true });
    }, limits.timeoutMs);
  });

  const result = runCommand(command, args).then((r) => {
    if (Buffer.byteLength(r.stdout) + Buffer.byteLength(r.stderr) > limits.maxOutputBytes) {
      return { exitCode: 1, stdout: "", stderr: "converter output exceeded limit", failedByLimit: true };
    }
    return r;
  });

  return Promise.race([result, timeout]).finally(() => clearTimeout(timer));
}

/** Exporté pour le test qui prouve qu'un outil lancé ne voit aucun secret de l'app. */
export function defaultRunCommand(command: string, args: string[]): Promise<CommandResult> {
  return new Promise((resolve) => {
    // Environnement filtré : l'outil tiers ne reçoit ni la clé de la base, ni la clé de licence, ni les jetons.
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], env: toolEnv() });
    let stdout = ""; let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    child.on("error", (err: Error) => resolve({ exitCode: 127, stdout, stderr: err.message }));
    child.on("close", (code: number | null) => resolve({ exitCode: code ?? 1, stdout, stderr }));
  });
}

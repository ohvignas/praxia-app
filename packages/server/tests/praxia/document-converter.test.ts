import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { convertDocument } from "../../src/api/v1/praxia/cases/document-converter.js";
import { isEncryptedFile, readTextFileMaybeEncrypted } from "../../src/api/v1/praxia/cases/file-crypto.js";
import type { CommandResult, RunCommand } from "../../src/api/v1/praxia/cases/document-normalizer.js";
import type { DocumentRuntime } from "../../src/api/v1/praxia/cases/document-runtime.js";

// Extracted markdown is encrypted at rest with PRAXIA_DB_KEY (32-byte hex).
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), "praxia-conv-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

function makeRunCommand(responses: Record<string, CommandResult>): RunCommand {
  return (command: string, _args: string[]): Promise<CommandResult> => {
    const key = command.split("/").pop() ?? command;
    if (key in responses) return Promise.resolve(responses[key]!);
    return Promise.resolve({ exitCode: 127, stdout: "", stderr: "not found" });
  };
}

// Comme makeRunCommand, mais enregistre l'ordre des binaires invoqués.
function makeTrackingRunCommand(responses: Record<string, CommandResult>): {
  runCommand: RunCommand;
  called: string[];
} {
  const called: string[] = [];
  const inner = makeRunCommand(responses);
  const runCommand: RunCommand = (command, args) => {
    called.push(command.split("/").pop() ?? command);
    return inner(command, args);
  };
  return { runCommand, called };
}

const fullRuntime: DocumentRuntime = {
  doclingBin: "/fake/docling",
  markitdownBin: "/fake/markitdown",
  pdftotextBin: "/fake/pdftotext",
  pdftoppmBin: null,
  tesseractBin: null,
};

const noDoclingRuntime: DocumentRuntime = {
  doclingBin: null,
  markitdownBin: "/fake/markitdown",
  pdftotextBin: "/fake/pdftotext",
  pdftoppmBin: null,
  tesseractBin: null,
};

describe("convertDocument", () => {
  it("uses pdftotext FIRST for a native-text PDF (no Docling run)", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "conclusions.pdf");
    await writeFile(originalPath, "fake pdf");

    // Texte dense (>1000 caractères) : PDF à texte natif typique d'un avocat.
    const { runCommand, called } = makeTrackingRunCommand({
      pdftotext: { exitCode: 0, stdout: "Texte natif des conclusions. ".repeat(50), stderr: "" },
      docling: { exitCode: 0, stdout: "", stderr: "" },
    });

    const result = await convertDocument({
      originalPath, normalizedDir, baseName: "abc123",
      runtime: fullRuntime, runCommand,
    });

    expect(result.engine).toBe("pdftotext-layout");
    // Docling (ML, lent) ne doit JAMAIS être lancé pour un PDF à texte natif.
    expect(called).not.toContain("docling");
  });

  it("falls back to Docling when the PDF has no text layer", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "scan.pdf");
    await writeFile(originalPath, "fake pdf");
    const baseName = "scan1";

    await writeFile(join(normalizedDir, `${baseName}.md`), "# Converted");
    await writeFile(join(normalizedDir, `${baseName}.json`), "{}");

    const { runCommand, called } = makeTrackingRunCommand({
      pdftotext: { exitCode: 0, stdout: "   \n", stderr: "" },
      docling: { exitCode: 0, stdout: "", stderr: "" },
    });

    const result = await convertDocument({
      originalPath, normalizedDir, baseName,
      runtime: fullRuntime, runCommand,
    });

    expect(result.engine).toBe("docling");
    expect(result.metadataPath).not.toBeNull();
    // Le sniff pdftotext (rapide) passe avant Docling.
    expect(called.indexOf("pdftotext")).toBeGreaterThanOrEqual(0);
    expect(called.indexOf("pdftotext")).toBeLessThan(called.indexOf("docling"));
  });

  it("routes sparse pdftotext text (<200 chars) to Docling", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "scan-entete.pdf");
    await writeFile(originalPath, "fake pdf");
    const baseName = "scan2";

    await writeFile(join(normalizedDir, `${baseName}.md`), "# Converted");
    await writeFile(join(normalizedDir, `${baseName}.json`), "{}");

    const result = await convertDocument({
      originalPath, normalizedDir, baseName,
      runtime: fullRuntime,
      runCommand: makeRunCommand({
        // Couche texte squelettique (numéro de page seul) → pas exploitable.
        pdftotext: { exitCode: 0, stdout: "Page 1", stderr: "" },
        docling: { exitCode: 0, stdout: "", stderr: "" },
      }),
    });

    expect(result.engine).toBe("docling");
  });

  it("prefers Docling for DOCX", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "report.docx");
    await writeFile(originalPath, "fake docx");
    const baseName = "def456";

    await writeFile(join(normalizedDir, `${baseName}.md`), "# Report");
    await writeFile(join(normalizedDir, `${baseName}.json`), "{}");

    const result = await convertDocument({
      originalPath, normalizedDir, baseName,
      runtime: fullRuntime,
      runCommand: makeRunCommand({ docling: { exitCode: 0, stdout: "", stderr: "" } }),
    });

    expect(result.engine).toBe("docling");
  });

  it("uses MarkItDown for .eml when Docling unsupported", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "mail.eml");
    await writeFile(originalPath, "From: test@test.com\nSubject: Hi\n\nBody");
    const baseName = "eml123";

    const result = await convertDocument({
      originalPath, normalizedDir, baseName,
      runtime: fullRuntime,
      runCommand: makeRunCommand({ markitdown: { exitCode: 0, stdout: "# Email\n\nBody", stderr: "" } }),
    });

    expect(result.engine).toBe("markitdown");
  });

  it("a tool that ran and failed is named in the error, without its output", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "mail.eml");
    await writeFile(originalPath, "From: test@test.com\nSubject: Hi\n\nBody");

    const failing = convertDocument({
      originalPath, normalizedDir, baseName: "eml-fail",
      runtime: fullRuntime,
      displayName: "courrier.eml",
      runCommand: makeRunCommand({ markitdown: { exitCode: 1, stdout: "", stderr: "Traceback /chemin/secret/interne.py" } }),
    });
    await expect(failing).rejects.toThrow(/La conversion de « courrier\.eml » a échoué : markitdown \(code 1\)/);
    await expect(failing).rejects.not.toThrow(/chemin\/secret|Traceback|Format non pris en charge/);
  });

  it("falls back to pdftotext when Docling unavailable", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "scan.pdf");
    await writeFile(originalPath, "fake pdf");
    const baseName = "pdf789";

    const result = await convertDocument({
      originalPath, normalizedDir, baseName,
      runtime: noDoclingRuntime,
      runCommand: makeRunCommand({ pdftotext: { exitCode: 0, stdout: "Extracted text content", stderr: "" } }),
    });

    expect(result.engine).toBe("pdftotext-layout");
  });

  it("reuses the sparse sniff text when Docling fails (no second pdftotext run)", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "large.pdf");
    await writeFile(originalPath, "fake pdf");

    const { runCommand, called } = makeTrackingRunCommand({
      pdftotext: { exitCode: 0, stdout: "Extracted fallback text", stderr: "" },
      docling: { exitCode: 124, stdout: "", stderr: "converter timed out", failedByLimit: true },
    });

    const result = await convertDocument({
      originalPath, normalizedDir, baseName: "fallback",
      runtime: fullRuntime, runCommand,
    });

    expect(result.engine).toBe("pdftotext-layout");
    await expect(readTextFileMaybeEncrypted(result.markdownPath)).resolves.toContain("Extracted fallback text");
    // Le résultat du sniff est réutilisé : pdftotext n'est lancé qu'une fois.
    expect(called.filter((c) => c === "pdftotext")).toHaveLength(1);
  });

  it("OCRs a scanned PDF when the sniff is empty and Docling times out", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "scanned.pdf");
    await writeFile(originalPath, "fake pdf");
    const baseName = "scanned";

    const ocrRuntime: DocumentRuntime = {
      ...fullRuntime,
      pdftoppmBin: "/fake/pdftoppm",
      tesseractBin: "/fake/tesseract",
    };
    const tracked = makeTrackingRunCommand({
      pdftotext: { exitCode: 0, stdout: "", stderr: "" },
      docling: { exitCode: 124, stdout: "", stderr: "converter timed out", failedByLimit: true },
      pdftoppm: { exitCode: 0, stdout: "", stderr: "" },
      tesseract: { exitCode: 0, stdout: "Texte OCR extrait de la page scannée", stderr: "" },
    });
    const { called } = tracked;
    // Le faux pdftoppm « rend » une page à `<prefix>-1.png` (lue ensuite par le faux tesseract).
    const runCommand: RunCommand = async (command, args) => {
      if (command.endsWith("pdftoppm")) await writeFile(`${args[args.length - 1]}-1.png`, "png");
      return tracked.runCommand(command, args);
    };

    const result = await convertDocument({
      originalPath, normalizedDir, baseName,
      runtime: ocrRuntime, runCommand,
    });

    expect(result.engine).toBe("ocr-tesseract");
    await expect(readTextFileMaybeEncrypted(result.markdownPath)).resolves.toContain("Texte OCR extrait");
    // Sniff réutilisé : pdftotext une seule fois, et l'ordre est sniff → Docling → OCR.
    expect(called.filter((c) => c === "pdftotext")).toHaveLength(1);
    expect(called.indexOf("pdftotext")).toBeLessThan(called.indexOf("docling"));
    expect(called.indexOf("docling")).toBeLessThan(called.indexOf("pdftoppm"));
  });

  it("OCR : pdftoppm qui échoue → aucun PNG en clair ni dans le dossier de données ni dans le tmp (audit H1-M1)", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "scanned.pdf");
    await writeFile(originalPath, "fake pdf");
    const fakeTmp = await tempDir();
    const savedTmp = process.env.TMPDIR;
    process.env.TMPDIR = fakeTmp;
    let renderPrefix = "";
    const inner = makeRunCommand({
      pdftotext: { exitCode: 0, stdout: "", stderr: "" },
      docling: { exitCode: 1, stdout: "", stderr: "boom" },
      tesseract: { exitCode: 0, stdout: "texte", stderr: "" },
    });
    // pdftoppm écrit une page puis échoue (crash à mi-rendu).
    const runCommand: RunCommand = async (command, args) => {
      if (command.endsWith("pdftoppm")) {
        renderPrefix = args[args.length - 1]!;
        await writeFile(`${renderPrefix}-01.png`, "png-en-clair");
        return { exitCode: 1, stdout: "", stderr: "render failed" };
      }
      return inner(command, args);
    };

    try {
      await expect(
        convertDocument({
          originalPath, normalizedDir, baseName: "scanned",
          runtime: { ...fullRuntime, pdftoppmBin: "/fake/pdftoppm", tesseractBin: "/fake/tesseract" },
          runCommand,
        }),
      ).rejects.toThrow();
    } finally {
      if (savedTmp === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = savedTmp;
    }

    expect(renderPrefix).not.toBe("");
    // Rasterisation hors du dossier de données.
    expect(renderPrefix.startsWith(dir + "/")).toBe(false);
    expect(renderPrefix.startsWith(fakeTmp + "/")).toBe(true);
    const pngs = async (root: string) =>
      (await readdir(root, { recursive: true })).filter((f) => String(f).toLowerCase().endsWith(".png"));
    expect(await pngs(normalizedDir)).toEqual([]);
    expect(await pngs(fakeTmp)).toEqual([]);
    expect(await readdir(fakeTmp)).toEqual([]);
  });

  it("falls back to MarkItDown when Docling times out on DOCX", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "large.docx");
    await writeFile(originalPath, "fake docx");

    const result = await convertDocument({
      originalPath, normalizedDir, baseName: "docx-fallback",
      runtime: fullRuntime,
      runCommand: makeRunCommand({
        docling: { exitCode: 124, stdout: "", stderr: "converter timed out", failedByLimit: true },
        markitdown: { exitCode: 0, stdout: "# Fallback DOCX", stderr: "" },
      }),
    });

    expect(result.engine).toBe("markitdown");
  });

  it("throws on timeout", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "huge.pdf");
    await writeFile(originalPath, "fake pdf");

    const runCommand: RunCommand = () => Promise.resolve({
      exitCode: 124, stdout: "", stderr: "converter timed out", failedByLimit: true,
    });

    await expect(
      convertDocument({
        originalPath, normalizedDir, baseName: "timeout",
        runtime: fullRuntime, runCommand,
      }),
    ).rejects.toThrow("Conversion interrompue");
  });

  it("handles markdown files directly", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "notes.md");
    await writeFile(originalPath, "# My Notes\n\nSome content");

    const result = await convertDocument({
      originalPath, normalizedDir, baseName: "notes",
      runtime: fullRuntime,
    });

    expect(result.engine).toBe("markdown-direct");
    const content = await readTextFileMaybeEncrypted(result.markdownPath);
    expect(content).toContain("My Notes");
  });

  it("handles text files directly", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "data.txt");
    await writeFile(originalPath, "plain text");

    const result = await convertDocument({
      originalPath, normalizedDir, baseName: "data",
      runtime: fullRuntime,
    });

    expect(result.engine).toBe("text-direct");
  });

  it("encrypts the extracted markdown at rest (secret professionnel)", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "out");
    await mkdir(normalizedDir, { recursive: true });
    const originalPath = join(dir, "note.txt");
    await writeFile(originalPath, "contenu confidentiel du client");

    const result = await convertDocument({
      originalPath, normalizedDir, baseName: "note",
      runtime: fullRuntime,
    });

    // On-disk markdown is ciphertext, not the extracted text.
    const onDisk = await readFile(result.markdownPath);
    expect(isEncryptedFile(onDisk)).toBe(true);
    expect(onDisk.toString("utf8").includes("contenu confidentiel")).toBe(false);
    // But it decrypts back to the real content.
    expect(await readTextFileMaybeEncrypted(result.markdownPath)).toContain("contenu confidentiel du client");
  });
});

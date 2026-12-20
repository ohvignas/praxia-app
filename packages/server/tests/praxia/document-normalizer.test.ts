import { access, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { normalizeDocument } from "../../src/api/v1/praxia/cases/document-normalizer.js";
import { readTextFileMaybeEncrypted } from "../../src/api/v1/praxia/cases/file-crypto.js";

// Extracted markdown is encrypted at rest with PRAXIA_DB_KEY (32-byte hex).
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "praxia-normalizer-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  const { rm } = await import("node:fs/promises");
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { force: true, recursive: true })));
});

describe("document normalizer", () => {
  it("copies markdown as the normalized artifact", async () => {
    const dir = await tempDir();
    const source = join(dir, "note.md");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "# Note\n\nMontant: 1 196,00 €\n", "utf8");

    const result = await normalizeDocument({
      originalPath: source,
      normalizedDir,
      baseName: "note",
      runCommand: () => Promise.resolve({ exitCode: 127, stdout: "", stderr: "not installed" }),
    });

    expect(result).toEqual({
      markdownPath: join(normalizedDir, "note.md"),
      metadataPath: null,
      engine: "markdown-direct",
    });
    await expect(readTextFileMaybeEncrypted(result.markdownPath)).resolves.toContain("Montant: 1 196,00 €");
  });

  it("wraps plain text as markdown with original filename heading", async () => {
    const dir = await tempDir();
    const source = join(dir, "avis.txt");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "Somme qu'il vous reste à payer\n1 196,00 €\n", "utf8");

    const result = await normalizeDocument({
      originalPath: source,
      normalizedDir,
      baseName: "avis",
      runCommand: () => Promise.resolve({ exitCode: 127, stdout: "", stderr: "not installed" }),
    });

    const markdown = await readTextFileMaybeEncrypted(result.markdownPath);
    expect(result.engine).toBe("text-direct");
    expect(markdown).toContain("# avis.txt");
    expect(markdown).toContain("Somme qu'il vous reste à payer");
  });

  it("wraps csv and json as markdown with original filename heading", async () => {
    const dir = await tempDir();
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    const csvPath = join(dir, "pieces.csv");
    const jsonPath = join(dir, "metadata.json");
    await writeFile(csvPath, "name,total\navis,1196\n", "utf8");
    await writeFile(jsonPath, "{\"total\":1196}\n", "utf8");

    const csvResult = await normalizeDocument({
      originalPath: csvPath,
      normalizedDir,
      baseName: "pieces",
      runCommand: () => Promise.resolve({ exitCode: 127, stdout: "", stderr: "not installed" }),
    });
    const jsonResult = await normalizeDocument({
      originalPath: jsonPath,
      normalizedDir,
      baseName: "metadata",
      runCommand: () => Promise.resolve({ exitCode: 127, stdout: "", stderr: "not installed" }),
    });

    await expect(readTextFileMaybeEncrypted(csvResult.markdownPath)).resolves.toContain("# pieces.csv");
    await expect(readTextFileMaybeEncrypted(jsonResult.markdownPath)).resolves.toContain("# metadata.json");
  });

  it("uses Docling for PDFs without a text layer (pdftotext sniff first)", async () => {
    const dir = await tempDir();
    const source = join(dir, "avis.pdf");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "%PDF-pretend", "utf8");

    const calls: string[][] = [];
    const result = await normalizeDocument({
      originalPath: source,
      normalizedDir,
      baseName: "avis",
      runCommand: async (command, args) => {
        calls.push([command, ...args]);
        await writeFile(join(normalizedDir, "avis.md"), "# Avis fiscal\n", "utf8");
        await writeFile(join(normalizedDir, "avis.json"), "{\"pages\":[]}\n", "utf8");
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    });

    // Le sniff pdftotext (rapide) passe en premier ; sans texte natif, Docling
    // prend le relais. E3: the original is decrypted to a short-lived temp
    // file (keeping the extension) before the converters read it by path.
    expect(calls[0]?.[0]).toBe("pdftotext");
    expect(calls[1]?.[0]).toBe("docling");
    expect(basename(calls[1]?.[1] ?? "")).toBe("original.pdf");
    expect(calls[1]?.slice(2)).toEqual(["--to", "md", "--to", "json", "--no-tables", "--device", "cpu", "--output", normalizedDir]);
    expect(result).toEqual({
      markdownPath: join(normalizedDir, "avis.md"),
      metadataPath: join(normalizedDir, "avis.json"),
      engine: "docling",
    });
  });

  it("returns Docling artifacts matching the current baseName when stale artifacts exist", async () => {
    const dir = await tempDir();
    const source = join(dir, "zz-current.pdf");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "%PDF-pretend", "utf8");
    await writeFile(join(normalizedDir, "old.md"), "# Old\n", "utf8");
    await writeFile(join(normalizedDir, "old.json"), "{\"old\":true}\n", "utf8");

    const result = await normalizeDocument({
      originalPath: source,
      normalizedDir,
      baseName: "zz-current",
      runCommand: async () => {
        await writeFile(join(normalizedDir, "zz-current.md"), "# Current\n", "utf8");
        await writeFile(join(normalizedDir, "zz-current.json"), "{\"current\":true}\n", "utf8");
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    });

    expect(result).toEqual({
      markdownPath: join(normalizedDir, "zz-current.md"),
      metadataPath: join(normalizedDir, "zz-current.json"),
      engine: "docling",
    });
    await expect(readTextFileMaybeEncrypted(result.markdownPath)).resolves.toContain("# Current");
  });

  it("rejects unsafe baseName values without writing outside normalizedDir", async () => {
    const dir = await tempDir();
    const source = join(dir, "avis.pdf");
    const normalizedDir = join(dir, "normalized");
    const outsideMarkdown = join(dir, "evil.md");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "%PDF-pretend", "utf8");

    await expect(
      normalizeDocument({
        originalPath: source,
        normalizedDir,
        baseName: "../evil",
        runCommand: (command) => {
          if (command === "docling") return Promise.resolve({ exitCode: 127, stdout: "", stderr: "not found" });
          return Promise.resolve({ exitCode: 0, stdout: "Fallback content\n", stderr: "" });
        },
      }),
    ).rejects.toThrow("invalid document baseName");
    await expect(access(outsideMarkdown)).rejects.toThrow();
  });

  it("uses configured Docling command when provided", async () => {
    const dir = await tempDir();
    const source = join(dir, "photo.png");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "png-pretend", "utf8");
    vi.stubEnv("PRAXIA_DOCLING_BIN", "/opt/docling/bin/docling");

    const calls: string[][] = [];
    await normalizeDocument({
      originalPath: source,
      normalizedDir,
      baseName: "photo",
      runCommand: async (command, args) => {
        calls.push([command, ...args]);
        await writeFile(join(normalizedDir, "photo.md"), "# Photo\n", "utf8");
        await writeFile(join(normalizedDir, "photo.json"), "{}\n", "utf8");
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    });

    expect(calls[0]?.[0]).toBe("/opt/docling/bin/docling");
  });

  it("uses pdftotext layout fallback when Docling is missing", async () => {
    const dir = await tempDir();
    const source = join(dir, "avis.pdf");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "%PDF-pretend", "utf8");

    const result = await normalizeDocument({
      originalPath: source,
      normalizedDir,
      baseName: "avis",
      runCommand: (command, args) => {
        if (command === "docling") return Promise.resolve({ exitCode: 127, stdout: "", stderr: "not found" });
        // E3: pdftotext reads the decrypted temp file (keeping the extension), not the encrypted original.
        expect(command).toBe("pdftotext");
        expect(args[0]).toBe("-layout");
        expect(basename(args[1] ?? "")).toBe("original.pdf");
        expect(args[2]).toBe("-");
        return Promise.resolve({ exitCode: 0, stdout: "Somme qu'il vous reste à payer\n1 196,00 €\n", stderr: "" });
      },
    });

    expect(result.engine).toBe("pdftotext-layout");
    await expect(readTextFileMaybeEncrypted(result.markdownPath)).resolves.toContain("1 196,00 €");
  });

  it("fails when a converter times out", async () => {
    const dir = await tempDir();
    const source = join(dir, "avis.pdf");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "%PDF-pretend", "utf8");

    await expect(
      normalizeDocument({
        originalPath: source,
        normalizedDir,
        baseName: "avis",
        runCommand: async (command) => {
          if (command === "docling") return { exitCode: 127, stdout: "", stderr: "not found" };
          await new Promise((resolve) => setTimeout(resolve, 50));
          return { exitCode: 0, stdout: "Fallback content\n", stderr: "" };
        },
        commandTimeoutMs: 1,
      }),
    ).rejects.toThrow("Conversion interrompue");
  });

  it("clears converter timeouts when an injected converter rejects", async () => {
    vi.useFakeTimers();
    const dir = await tempDir();
    const source = join(dir, "avis.pdf");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "%PDF-pretend", "utf8");

    await expect(
      normalizeDocument({
        originalPath: source,
        normalizedDir,
        baseName: "avis",
        runCommand: () => Promise.reject(new Error("converter crashed")),
        commandTimeoutMs: 1_000,
      }),
    ).rejects.toThrow("converter crashed");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("caps converter output", async () => {
    const dir = await tempDir();
    const source = join(dir, "avis.pdf");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "%PDF-pretend", "utf8");

    await expect(
      normalizeDocument({
        originalPath: source,
        normalizedDir,
        baseName: "avis",
        runCommand: (command) => {
          if (command === "docling") return Promise.resolve({ exitCode: 127, stdout: "", stderr: "not found" });
          return Promise.resolve({ exitCode: 0, stdout: "x".repeat(2_000_000), stderr: "" });
        },
        maxOutputBytes: 16,
      }),
    ).rejects.toThrow("Conversion interrompue");
  });

  it("falls back when Docling is stopped by a limit", async () => {
    const dir = await tempDir();
    const source = join(dir, "avis.pdf");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "%PDF-pretend", "utf8");

    const calls: string[] = [];
    const result = await normalizeDocument({
      originalPath: source,
      normalizedDir,
      baseName: "avis",
      runCommand: (command) => {
        calls.push(command);
        if (command === "docling") {
          return Promise.resolve({ exitCode: 124, stdout: "", stderr: "converter timed out", failedByLimit: true });
        }
        return Promise.resolve({ exitCode: 0, stdout: "Fallback content\n", stderr: "" });
      },
    });

    expect(result.engine).toBe("pdftotext-layout");
    // Sniff d'abord ; Docling échoue (limite) → le texte du sniff est réutilisé
    // sans relancer pdftotext.
    expect(calls).toEqual(["pdftotext", "docling"]);
  });

  it("falls back for PDFs when Docling exits successfully without a markdown artifact", async () => {
    const dir = await tempDir();
    const source = join(dir, "avis.pdf");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "%PDF-pretend", "utf8");

    const result = await normalizeDocument({
      originalPath: source,
      normalizedDir,
      baseName: "avis",
      runCommand: async (command) => {
        if (command === "docling") {
          await writeFile(join(normalizedDir, "avis.json"), "{\"pages\":[]}\n", "utf8");
          return { exitCode: 0, stdout: "", stderr: "" };
        }
        return { exitCode: 0, stdout: "Fallback content\n", stderr: "" };
      },
    });

    expect(result.engine).toBe("pdftotext-layout");
    expect(result.metadataPath).toBeNull();
  });

  it("falls back for PDFs when Docling exits successfully without a json artifact", async () => {
    const dir = await tempDir();
    const source = join(dir, "avis.pdf");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "%PDF-pretend", "utf8");

    const result = await normalizeDocument({
      originalPath: source,
      normalizedDir,
      baseName: "avis",
      runCommand: async (command) => {
        if (command === "docling") {
          await writeFile(join(normalizedDir, "avis.md"), "# Avis fiscal\n", "utf8");
          return { exitCode: 0, stdout: "", stderr: "" };
        }
        return { exitCode: 0, stdout: "Fallback content\n", stderr: "" };
      },
    });

    expect(result.engine).toBe("pdftotext-layout");
    expect(result.metadataPath).toBeNull();
  });

  it("throws for docx when Docling exits successfully without required artifacts", async () => {
    const dir = await tempDir();
    const source = join(dir, "avis.docx");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "docx-pretend", "utf8");

    await expect(
      normalizeDocument({
        originalPath: source,
        normalizedDir,
        baseName: "avis",
        runCommand: () => Promise.resolve({ exitCode: 0, stdout: "", stderr: "" }),
      }),
    ).rejects.toThrow("Format non pris en charge");
  });

  it("writes pdftotext stdout exactly to markdown", async () => {
    const dir = await tempDir();
    const source = join(dir, "avis.pdf");
    const normalizedDir = join(dir, "normalized");
    const stdout = "  Somme qu'il vous reste à payer\n\n1 196,00 €\n  ";
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "%PDF-pretend", "utf8");

    const result = await normalizeDocument({
      originalPath: source,
      normalizedDir,
      baseName: "avis",
      runCommand: (command) => {
        if (command === "docling") return Promise.resolve({ exitCode: 127, stdout: "", stderr: "not found" });
        return Promise.resolve({ exitCode: 0, stdout, stderr: "" });
      },
    });

    await expect(readTextFileMaybeEncrypted(result.markdownPath)).resolves.toBe(stdout);
  });

  it("throws a normalized error when no method succeeds", async () => {
    const dir = await tempDir();
    const source = join(dir, "avis.pdf");
    const normalizedDir = join(dir, "normalized");
    await mkdir(normalizedDir, { recursive: true });
    await writeFile(source, "%PDF-pretend", "utf8");

    await expect(
      normalizeDocument({
        originalPath: source,
        normalizedDir,
        baseName: "avis",
        runCommand: () => Promise.resolve({ exitCode: 1, stdout: "", stderr: "failed" }),
      }),
    ).rejects.toThrow("OCR sans résultat");
  });
});

import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  ensureLegalDocumentOffsetIndex,
  ensureLegalLibraryTocIndex,
  extractLeadingId,
  findLegalLibraryDocument,
  readLegalLibraryTocRoots,
} from "./library-index.js";

const SIDECAR = "documents.offset-index.v1";
const TOC_SIDECAR = "toc-index.v1";

function docLine(id: string, overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id,
    jurisdictionId: "FR",
    sourceId: "s",
    sourceKind: "regulation",
    title: "t",
    citation: "c",
    url: "https://x.fr",
    effectiveDate: null,
    updatedAt: "2026-01-01",
    codeTitle: null,
    articleNumber: null,
    decisionNumber: null,
    parentPath: [],
    metadata: {},
    text: "corps",
    ...overrides,
  });
}

function makePack(ids: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "legal-lib-"));
  const body = ids.map((id) => docLine(id)).join("\n") + "\n";
  writeFileSync(join(dir, "documents.jsonl"), body, "utf8");
  return dir;
}

describe("extractLeadingId", () => {
  it("extracts the id from a normal line", () => {
    const line = Buffer.from('{"id":"dila-legi-LEGIARTI000006199800","jurisdictionId":"FR"}');
    expect(extractLeadingId(line)).toBe("dila-legi-LEGIARTI000006199800");
  });

  it("handles an id containing an escaped quote", () => {
    const raw = JSON.stringify({ id: 'weird"id', x: 1 });
    expect(extractLeadingId(Buffer.from(raw))).toBe('weird"id');
  });

  it("returns null on a line that does not start with the id pattern", () => {
    expect(extractLeadingId(Buffer.from('{"jurisdictionId":"FR","id":"x"}'))).toBeNull();
    expect(extractLeadingId(Buffer.from("not json at all"))).toBeNull();
  });
});

describe("findLegalLibraryDocument", () => {
  it("finds a document by id and returns null for an unknown id", async () => {
    const packDir = makePack(["doc-a", "doc-b", "doc-c"]);

    const found = await findLegalLibraryDocument({ packDir, documentId: "doc-b" });
    expect(found?.id).toBe("doc-b");

    const missing = await findLegalLibraryDocument({ packDir, documentId: "nope" });
    expect(missing).toBeNull();
  });
});

describe("offset-index sidecar", () => {
  it("persists a sidecar with the correct header and entry count after warming", async () => {
    const packDir = makePack(["doc-a", "doc-b", "doc-c"]);
    const jsonlPath = join(packDir, "documents.jsonl");

    await ensureLegalDocumentOffsetIndex(packDir);

    const sidecarPath = join(packDir, SIDECAR);
    const sidecar = readFileSync(sidecarPath, "utf8");
    const lines = sidecar.split("\n").filter((l) => l.length > 0);

    const header = JSON.parse(lines[0] ?? "") as { v: number; size: number; mtimeMs: number };
    const stats = statSync(jsonlPath);
    expect(header.v).toBe(1);
    expect(header.size).toBe(stats.size);
    expect(header.mtimeMs).toBe(stats.mtimeMs);

    // 3 documents → 3 entry lines after the header.
    expect(lines.length - 1).toBe(3);
    for (const entry of lines.slice(1)) {
      const [, offset, length] = entry.split("\t");
      expect(Number.isInteger(Number(offset))).toBe(true);
      expect(Number.isInteger(Number(length))).toBe(true);
    }

    // Second access still resolves documents (sidecar reload path).
    const found = await findLegalLibraryDocument({ packDir, documentId: "doc-c" });
    expect(found?.id).toBe("doc-c");
  });

  it("rebuilds when the sidecar header size is stale (document still found)", async () => {
    const packDir = makePack(["doc-a", "doc-b"]);
    const sidecarPath = join(packDir, SIDECAR);

    await ensureLegalDocumentOffsetIndex(packDir);

    // Corrupt the sidecar header so size no longer matches the real file.
    const original = readFileSync(sidecarPath, "utf8").split("\n");
    original[0] = JSON.stringify({ v: 1, size: 999999, mtimeMs: 0 });
    writeFileSync(sidecarPath, original.join("\n"), "utf8");

    // Lookup must fall back to a rebuild and still find the document.
    const found = await findLegalLibraryDocument({ packDir, documentId: "doc-b" });
    expect(found?.id).toBe("doc-b");
  });
});

function tocLine(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: "toc-x",
    jurisdictionId: "FR",
    sourceId: "dila-legifrance-open-data",
    sourceKind: "statute",
    title: "Titre",
    path: ["Titre"],
    parentPath: [],
    depth: 1,
    articleNumber: null,
    ...overrides,
  });
}

function makeTocPack(rows: Record<string, unknown>[]): string {
  const dir = mkdtempSync(join(tmpdir(), "legal-toc-"));
  const body = rows.map((r) => tocLine(r)).join("\n") + "\n";
  writeFileSync(join(dir, "toc.jsonl"), body, "utf8");
  return dir;
}

describe("toc-index sidecar", () => {
  it("persists a sidecar with the correct header after warming", async () => {
    const packDir = makeTocPack([
      { id: "code-civil", title: "Code civil", path: ["Code civil"], parentPath: [], depth: 1 },
      {
        id: "art-1",
        title: "Article 1",
        path: ["Code civil", "Article 1"],
        parentPath: ["Code civil"],
        depth: 2,
        articleNumber: "1",
      },
    ]);
    const tocPath = join(packDir, "toc.jsonl");

    await ensureLegalLibraryTocIndex(packDir);

    const sidecarPath = join(packDir, TOC_SIDECAR);
    const sidecar = readFileSync(sidecarPath, "utf8");
    const lines = sidecar.split("\n").filter((l) => l.length > 0);

    const header = JSON.parse(lines[0] ?? "") as { v: number; size: number; mtimeMs: number };
    const stats = statSync(tocPath);
    expect(header.v).toBe(1);
    expect(header.size).toBe(stats.size);
    expect(header.mtimeMs).toBe(stats.mtimeMs);

    // At least one bucket line after the header.
    expect(lines.length).toBeGreaterThan(1);
  });

  it("returns the same roots whether or not a sidecar is present", async () => {
    const rows = [
      { id: "code-civil", title: "Code civil", path: ["Code civil"], parentPath: [], depth: 1 },
      { id: "code-penal", title: "Code pénal", path: ["Code pénal"], parentPath: [], depth: 1 },
    ];

    // Pack A: no sidecar yet → build path (also writes the sidecar).
    const packA = makeTocPack(rows);
    const rootsBuilt = await readLegalLibraryTocRoots(packA, { limit: 50 });

    // Pack B: copy the same toc.jsonl AND the freshly written sidecar from A,
    // so the read goes through the sidecar-load path (fresh process cache).
    const packB = mkdtempSync(join(tmpdir(), "legal-toc-"));
    writeFileSync(join(packB, "toc.jsonl"), readFileSync(join(packA, "toc.jsonl"), "utf8"), "utf8");
    writeFileSync(
      join(packB, TOC_SIDECAR),
      readFileSync(join(packA, TOC_SIDECAR), "utf8"),
      "utf8",
    );
    const rootsFromSidecar = await readLegalLibraryTocRoots(packB, { limit: 50 });

    expect(rootsFromSidecar.entries.map((e) => e.title)).toEqual(
      rootsBuilt.entries.map((e) => e.title),
    );
    expect(rootsFromSidecar.entries.length).toBeGreaterThan(0);
  });

  it("rebuilds when the sidecar header size is stale (roots still correct)", async () => {
    const rows = [
      { id: "code-civil", title: "Code civil", path: ["Code civil"], parentPath: [], depth: 1 },
    ];
    const packBuilt = makeTocPack(rows);
    await ensureLegalLibraryTocIndex(packBuilt);
    const expected = await readLegalLibraryTocRoots(packBuilt, { limit: 50 });

    // Fresh pack with the same content but a corrupted (stale) sidecar header.
    const packDir = makeTocPack(rows);
    const sidecarSrc = readFileSync(join(packBuilt, TOC_SIDECAR), "utf8").split("\n");
    sidecarSrc[0] = JSON.stringify({ v: 1, size: 999999, mtimeMs: 0 });
    writeFileSync(join(packDir, TOC_SIDECAR), sidecarSrc.join("\n"), "utf8");

    const roots = await readLegalLibraryTocRoots(packDir, { limit: 50 });
    expect(roots.entries.map((e) => e.title)).toEqual(expected.entries.map((e) => e.title));
    expect(roots.entries.length).toBeGreaterThan(0);
  });
});

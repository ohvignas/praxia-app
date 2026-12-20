import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleListCases } from "../../src/api/v1/praxia/cases/handlers.js";
import type { PraxiaHandlerContext } from "../../src/api/v1/praxia/context.js";

const CASE_ID = "seed-case-0190";
const SHA = "a".repeat(64);

function makeManifestEntry(dataDir: string) {
  return {
    id: SHA,
    caseId: CASE_ID,
    originalName: "doc.md",
    sourcePath: join(dataDir, "src", "doc.md"),
    sourceRootName: "doc.md",
    sourceRelativePath: "doc.md",
    storedPath: join(dataDir, "case-documents", CASE_ID, "originals", "doc.md", SHA, "doc.md"),
    anythingLocation: null,
    sizeBytes: 42,
    sha256: SHA,
    status: "indexed",
    createdAt: "2026-05-31T00:00:00.000Z",
    normalizedPath: null,
    normalizationEngine: null,
    metadataPath: null,
  };
}

function makeCtx(): PraxiaHandlerContext {
  return {
    auth: { verifyBearer: () => Promise.resolve({ userId: 42, cabinetId: "cab-1", isAdmin: true }) },
    audit: { log: () => Promise.resolve() },
    cases: {
      create: () => Promise.reject(new Error("unused")),
      list: () =>
        Promise.resolve({
          data: [{
            id: CASE_ID,
            reference: "2024/0190",
            client_name: "SCI",
            matter: "X",
            sensitivity: "medium" as const,
            jurisdiction_id: "FR" as const,
            created_at: "2026-05-30T00:00:00Z",
            pieces_count: 0,
          }],
          next_cursor: null,
        }),
      get: () => Promise.resolve(null),
      audit: () => Promise.resolve([]),
    },
  } as unknown as PraxiaHandlerContext;
}

let dataDir: string;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "praxia-pieces-"));
  const storedDir = join(dataDir, "case-documents", CASE_ID, "originals", "doc.md", SHA);
  mkdirSync(storedDir, { recursive: true });
  // Write manifest with 2 documents (both share the same storedPath, valid for count test)
  const entry = makeManifestEntry(dataDir);
  const entry2 = { ...entry, id: "b".repeat(64), sha256: "b".repeat(64), storedPath: join(dataDir, "case-documents", CASE_ID, "originals", "doc2.md", "b".repeat(64), "doc2.md") };
  const storedDir2 = join(dataDir, "case-documents", CASE_ID, "originals", "doc2.md", "b".repeat(64));
  mkdirSync(storedDir2, { recursive: true });
  writeFileSync(
    join(dataDir, "case-documents", CASE_ID, "manifest.json"),
    JSON.stringify({ documents: [entry, entry2] }),
  );
});
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

describe("handleListCases pieces_count enrichment", () => {
  it("sets pieces_count from the case document manifest", async () => {
    const res = await handleListCases({}, "Bearer x", makeCtx(), { dataDir });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.body.data[0]!.pieces_count).toBe(2);
  });
});

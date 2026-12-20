import { readFile, mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, describe, expect, it } from "vitest";

import {
  openCaseSearchIndex,
  SEARCH_SCHEMA_SQL,
} from "../../src/api/v1/praxia/cases/case-search-index.js";
import type { PraxiaDocumentChunk } from "../../src/api/v1/praxia/cases/document-model.js";

const KEY = Buffer.alloc(32, 7);
const WRONG_KEY = Buffer.alloc(32, 9);

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "praxia-fts-enc-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function chunk(overrides: Partial<PraxiaDocumentChunk> = {}): PraxiaDocumentChunk {
  return {
    id: "chunk-1",
    caseId: "case-a",
    documentId: "doc-1",
    sourceRootName: "Client A",
    sourceRelativePath: "Pieces/contrat.md",
    pageStart: 1,
    pageEnd: 1,
    headingPath: ["Contrat"],
    text: "Le client NOM-CLIENT-ULTRASECRET doit payer la somme convenue.",
    tokenEstimate: 12,
    sha256: "abc123",
    ...overrides,
  };
}

describe("case search index encryption at rest", () => {
  it("never writes document text in plaintext on disk", async () => {
    const dir = await tempDir();
    const index = await openCaseSearchIndex(dir, KEY);
    index.upsertChunks([chunk()]);
    index.close();

    const raw = await readFile(join(dir, "search", "case-chunks.sqlite"));
    expect(raw.includes(Buffer.from("ULTRASECRET"))).toBe(false);
    expect(raw.includes(Buffer.from("SQLite format 3"))).toBe(false);
  });

  it("rejects opening with a wrong key", async () => {
    const dir = await tempDir();
    const index = await openCaseSearchIndex(dir, KEY);
    index.upsertChunks([chunk()]);
    index.close();

    await expect(openCaseSearchIndex(dir, WRONG_KEY)).rejects.toThrow();
  });

  it("migrates a legacy plaintext index without losing rows", async () => {
    const dir = await tempDir();
    const searchDir = join(dir, "search");
    await mkdir(searchDir, { recursive: true });
    const dbPath = join(searchDir, "case-chunks.sqlite");

    // Index hérité EN CLAIR (pré-chiffrement), avec le schéma réel.
    const plain = new Database(dbPath);
    plain.exec(SEARCH_SCHEMA_SQL);
    plain
      .prepare(
        `INSERT INTO case_chunks
           (id, case_id, document_id, source_root_name, source_relative_path,
            page_start, page_end, heading_path_json, text, token_estimate, sha256, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "legacy-1",
        "case-a",
        "doc-legacy",
        "Client A",
        "Pieces/ancien.md",
        1,
        1,
        JSON.stringify(["Ancien"]),
        "Document ANCIEN-CONTENU conservé pour le dossier.",
        8,
        "deadbeef",
        new Date().toISOString(),
      );
    plain
      .prepare(
        `INSERT INTO case_chunks_fts (id, case_id, source_label, heading_text, text)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        "legacy-1",
        "case-a",
        "Client A/Pieces/ancien.md",
        "Ancien",
        "Document ANCIEN-CONTENU conservé pour le dossier.",
      );
    plain.close();

    const index = await openCaseSearchIndex(dir, KEY);
    const hits = index.search("case-a", "ancien contenu", 5);
    index.close();

    expect(hits).toHaveLength(1);
    expect(hits[0]?.id).toBe("legacy-1");
    expect(hits[0]?.text).toContain("ANCIEN-CONTENU");

    const raw = await readFile(dbPath);
    expect(raw.includes(Buffer.from("ANCIEN-CONTENU"))).toBe(false);
  });
});

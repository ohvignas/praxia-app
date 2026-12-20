import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { legalKnowledgeRoot } from "@praxia/legal-knowledge";
import {
  handleGetLegalLibraryTocChildren,
  handleGetLegalLibraryTocRoots,
} from "../../src/api/v1/praxia/legal-library/handlers.js";

let dir = "";

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = "";
});

describe("lazy TOC handlers", () => {
  it("roots handler returns paginated roots with has_children", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-toc-lazy-"));
    await writeLegalPack(dir);

    const out = await handleGetLegalLibraryTocRoots({
      dataRoot: dir,
      jurisdictionId: "FR",
      limit: 50,
    });

    expect(out.ok).toBe(true);
    if (out.ok) {
      // WS-B: roots are now source SECTIONS (canonical order statute -> regulation),
      // each containing the real codes/texts of that source kind.
      expect(out.body.data.map((e) => e.id)).toEqual(["sec:statute", "sec:regulation"]);
      const statute = out.body.data.find((e) => e.id === "sec:statute");
      const regulation = out.body.data.find((e) => e.id === "sec:regulation");
      expect(statute).toBeDefined();
      expect(regulation).toBeDefined();
      expect(statute?.has_children).toBe(true);
      expect(regulation?.has_children).toBe(true);
      expect(statute).toHaveProperty("path_key");
      expect(out.body.next_cursor).toBeNull();
    }
  });

  it("children handler returns children of a node by its path_key", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-toc-lazy-"));
    await writeLegalPack(dir);

    const roots = await handleGetLegalLibraryTocRoots({
      dataRoot: dir,
      jurisdictionId: "FR",
      limit: 50,
    });
    expect(roots.ok).toBe(true);
    if (!roots.ok) return;
    // WS-B: the real root (Décret A, regulation) now sits under its source section.
    const regulationSection = roots.body.data.find((e) => e.id === "sec:regulation");
    expect(regulationSection).toBeDefined();
    if (!regulationSection) return;

    const sectionKids = await handleGetLegalLibraryTocChildren({
      dataRoot: dir,
      jurisdictionId: "FR",
      parentKey: regulationSection.path_key,
      limit: 50,
    });
    expect(sectionKids.ok).toBe(true);
    if (!sectionKids.ok) return;
    const rootA = sectionKids.body.data.find((e) => e.id === "toc-A");
    expect(rootA).toBeDefined();
    if (!rootA) return;

    const kids = await handleGetLegalLibraryTocChildren({
      dataRoot: dir,
      jurisdictionId: "FR",
      parentKey: rootA.path_key,
      limit: 50,
    });
    expect(kids.ok).toBe(true);
    if (kids.ok) {
      expect(kids.body.data.map((e) => e.id)).toEqual(["toc-A-T1"]);
      expect(kids.body.data[0]?.has_children).toBe(true);
    }

    const titre = kids.ok ? kids.body.data[0] : undefined;
    expect(titre).toBeDefined();
    if (!titre) return;
    const leaves = await handleGetLegalLibraryTocChildren({
      dataRoot: dir,
      jurisdictionId: "FR",
      parentKey: titre.path_key,
      limit: 50,
    });
    expect(leaves.ok).toBe(true);
    if (leaves.ok) {
      expect(leaves.body.data[0]?.id).toBe("art-1");
      expect(leaves.body.data[0]?.has_children).toBe(false);
      expect(leaves.body.data[0]?.article_number).toBe("1");
    }
  });

  it("paginates roots via next_cursor", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-toc-lazy-"));
    await writeLegalPack(dir);

    const p1 = await handleGetLegalLibraryTocRoots({
      dataRoot: dir,
      jurisdictionId: "FR",
      limit: 1,
    });
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;
    expect(p1.body.data.map((e) => e.id)).toEqual(["sec:statute"]);
    expect(p1.body.next_cursor).toBe("1");

    expect(p1.body.next_cursor).not.toBeNull();
    const p2 = await handleGetLegalLibraryTocRoots({
      dataRoot: dir,
      jurisdictionId: "FR",
      limit: 1,
      cursor: p1.body.next_cursor as string,
    });
    expect(p2.ok).toBe(true);
    if (p2.ok) {
      expect(p2.body.data.map((e) => e.id)).toEqual(["sec:regulation"]);
      expect(p2.body.next_cursor).toBeNull();
    }
  });

  it("returns 404 when the pack is not installed", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-toc-lazy-"));

    const out = await handleGetLegalLibraryTocRoots({
      dataRoot: dir,
      jurisdictionId: "FR",
      limit: 50,
    });

    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.status).toBe(404);
    }
  });
});

async function writeLegalPack(dataRoot: string): Promise<void> {
  const packDir = join(legalKnowledgeRoot(dataRoot), "active", "FR");
  await mkdir(packDir, { recursive: true });
  const manifest = {
    packId: "fr-official",
    jurisdictionId: "FR",
    version: "2026.05.21",
    generatedAt: "2026-05-20T00:00:00.000Z",
    minAppVersion: "0.1.0",
    coverage: {
      label: "France - Légifrance open data LEGI",
      canonicalNotice: "Verifier la source officielle avant tout acte.",
      jurisdictions: ["FR"],
      sourceKinds: ["statute"],
    },
    sourceSnapshot: [
      {
        sourceId: "dila-legifrance-open-data",
        checkedAt: "2026-05-20T00:00:00.000Z",
        upstreamVersion: "LEGI_20260519-213511.tar.gz",
      },
    ],
    artifacts: [
      { path: "toc.jsonl", sha256: "a".repeat(64), bytes: 0, role: "toc" },
      { path: "documents.jsonl", sha256: "b".repeat(64), bytes: 0, role: "documents" },
      { path: "chunks.jsonl", sha256: "c".repeat(64), bytes: 0, role: "index" },
    ],
  };
  await writeFile(join(packDir, "manifest.json"), JSON.stringify(manifest));
  await writeFile(
    join(packDir, "install-record.json"),
    JSON.stringify({
      packId: "fr-official",
      jurisdictionId: "FR",
      version: "2026.05.21",
      activeDir: packDir,
      installedAt: "2026-05-20T00:00:00.000Z",
      previousVersion: null,
    }),
  );
  await writeFile(
    join(packDir, "toc.jsonl"),
    jsonl([
      {
        id: "toc-A",
        jurisdictionId: "FR",
        sourceId: "s",
        sourceKind: "regulation",
        title: "Décret A",
        path: ["Décret A"],
        parentPath: [],
        depth: 1,
      },
      {
        id: "toc-A-T1",
        jurisdictionId: "FR",
        sourceId: "s",
        sourceKind: "regulation",
        title: "Titre I",
        path: ["Décret A", "Titre I"],
        parentPath: ["Décret A"],
        depth: 2,
      },
      {
        id: "art-1",
        jurisdictionId: "FR",
        sourceId: "s",
        sourceKind: "regulation",
        title: "Article 1",
        path: ["Décret A", "Titre I", "Article 1"],
        parentPath: ["Décret A", "Titre I"],
        depth: 3,
        articleNumber: "1",
      },
      {
        id: "toc-B",
        jurisdictionId: "FR",
        sourceId: "s",
        sourceKind: "statute",
        title: "Loi B",
        path: ["Loi B"],
        parentPath: [],
        depth: 1,
      },
    ]),
  );
}

function jsonl(rows: readonly unknown[]): string {
  return `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`;
}

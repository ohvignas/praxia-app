import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { legalKnowledgeRoot } from "@praxia/legal-knowledge";
import {
  handleGetLegalKnowledgeStatus,
  handleSearchLegalKnowledge,
} from "../../src/api/v1/praxia/legal-knowledge/handlers.js";

let dir = "";

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = "";
});

describe("legal knowledge handlers", () => {
  it("reports no installed pack without pretending content exists", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-empty-legal-"));

    const result = await handleGetLegalKnowledgeStatus({
      dataRoot: dir,
      selectedJurisdictionId: "FR",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.body).toMatchObject({
        selected_jurisdiction_id: "FR",
        installed: false,
        stale: false,
        freshness: null,
        pack: null,
      });
    }
  });

  it("returns empty legal search when no local pack is installed", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-empty-legal-"));

    const result = await handleSearchLegalKnowledge({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "article 1103 code civil",
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.body.data).toEqual([]);
  });

  it("returns cited legal search hits from an installed pack", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-"));
    const packDir = join(legalKnowledgeRoot(dir), "active", "FR");
    await mkdir(packDir, { recursive: true });
    await writeFile(
      join(packDir, "chunks.jsonl"),
      JSON.stringify({
        id: "fr-code-civil-1103",
        title: "Code civil - Article 1103",
        sourceId: "legifrance",
        jurisdictionId: "FR",
        citation: "Code civil, art. 1103",
        url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
        text: "Les contrats legalement formes tiennent lieu de loi a ceux qui les ont faits.",
      }),
    );

    const result = await handleSearchLegalKnowledge({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "force obligatoire contrat",
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.body.data[0]?.citation).toBe("Code civil, art. 1103");
  });

  it("reports stale legal packs from source snapshot age", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-"));
    const packDir = join(legalKnowledgeRoot(dir), "active", "FR");
    await mkdir(packDir, { recursive: true });
    await writeFile(
      join(packDir, "manifest.json"),
      JSON.stringify({
        packId: "fr-official",
        jurisdictionId: "FR",
        version: "2026.05.21",
        generatedAt: "2026-05-20T00:00:00.000Z",
        minAppVersion: "0.1.0",
        coverage: {
          label: "France - Légifrance open data LEGI",
          canonicalNotice: "Verifier la source officielle avant tout acte.",
          jurisdictions: ["FR"],
          sourceKinds: ["statute", "regulation"],
        },
        sourceSnapshot: [
          {
            sourceId: "dila-legifrance-open-data",
            checkedAt: "2026-05-20T00:00:00.000Z",
            upstreamVersion: "LEGI_20260519-213511.tar.gz",
          },
        ],
        artifacts: [{ path: "chunks.jsonl", sha256: "a".repeat(64), bytes: 0, role: "index" }],
      }),
    );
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

    const result = await handleGetLegalKnowledgeStatus({
      dataRoot: dir,
      selectedJurisdictionId: "FR",
      now: new Date("2026-05-22T18:00:00.000Z"),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.body.stale).toBe(true);
      expect(result.body.freshness).toMatchObject({
        status: "stale",
        sourceId: "dila-legifrance-open-data",
      });
    }
  });
});

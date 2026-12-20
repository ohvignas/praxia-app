import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { legalKnowledgeRoot } from "@praxia/legal-knowledge";
import { handleSearchLegalLibrary } from "../../src/api/v1/praxia/legal-library/handlers.js";
import type {
  TextRerankCandidate,
  TextReranker,
} from "../../src/api/v1/praxia/rerank/text-reranker.js";

let dir = "";

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = "";
  vi.restoreAllMocks();
});

/** Reranker factice déterministe : inverse l'ordre des candidats reçus. */
function reversingReranker(seen: TextRerankCandidate[][]): TextReranker {
  return {
    rank: (query, candidates) => {
      void query;
      seen.push(candidates);
      return Promise.resolve(
        [...candidates].reverse().map((candidate, i) => ({
          id: candidate.id,
          score: candidates.length - i,
        })),
      );
    },
  };
}

describe("recherche bibliothèque rerankée", () => {
  it("réordonne les résultats selon le reranker injecté en préservant tous les champs", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-rerank-"));
    await writeLegalPack(dir);

    const seen: TextRerankCandidate[][] = [];
    const result = await handleSearchLegalLibrary({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "contrat",
      reranker: reversingReranker(seen),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      // Ordre BM25 = c1, c2, c3 — le reranker factice inverse.
      expect(result.body.data.map((hit) => hit.id)).toEqual([
        "FR-chunk-3",
        "FR-chunk-2",
        "FR-chunk-1",
      ]);
      // Tous les champs du hit sont préservés (objet réordonné, pas reconstruit).
      expect(result.body.data[2]).toMatchObject({
        id: "FR-chunk-1",
        documentId: "LEGIARTI000000000001",
        title: "Contrat de vente",
        sourceId: "legifrance",
        jurisdictionId: "FR",
        citation: "Code civil, art. 1101 - contrat",
        url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000000000001",
        codeTitle: "Code civil",
        text: "Le contrat de vente engage le vendeur et acheteur.",
      });
      expect(result.body.data[2]?.score).toBeGreaterThan(0);
      // Le reranker a vu chaque candidat avec son id stable + son texte.
      expect(seen).toHaveLength(1);
      expect(seen[0]?.map((candidate) => candidate.id)).toEqual([
        "FR-chunk-1",
        "FR-chunk-2",
        "FR-chunk-3",
      ]);
      expect(seen[0]?.every((candidate) => candidate.text.length > 0)).toBe(true);
    }
  });

  it("élargit les candidats BM25 au-delà de la limite demandée puis tronque après rerank", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-rerank-"));
    await writeLegalPack(dir);

    const seen: TextRerankCandidate[][] = [];
    const result = await handleSearchLegalLibrary({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "contrat",
      limit: 2,
      reranker: reversingReranker(seen),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      // Les 3 chunks matchent : avec limit=2 le reranker doit quand même tous les voir.
      expect(seen[0]).toHaveLength(3);
      expect(result.body.data.map((hit) => hit.id)).toEqual(["FR-chunk-3", "FR-chunk-2"]);
    }
  });

  it("conserve l'ordre BM25 sans reranker", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-rerank-"));
    await writeLegalPack(dir);

    const result = await handleSearchLegalLibrary({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "contrat",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.body.data.map((hit) => hit.id)).toEqual([
        "FR-chunk-1",
        "FR-chunk-2",
        "FR-chunk-3",
      ]);
    }
  });

  it("replie sur l'ordre BM25 quand le reranker rejette (warn une seule fois)", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-rerank-"));
    await writeLegalPack(dir);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const failing: TextReranker = {
      rank: () => Promise.reject(new Error("modèle indisponible")),
    };

    const first = await handleSearchLegalLibrary({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "contrat",
      limit: 2,
      reranker: failing,
    });
    const second = await handleSearchLegalLibrary({
      dataRoot: dir,
      jurisdictionId: "FR",
      query: "contrat",
      limit: 2,
      reranker: failing,
    });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (first.ok && second.ok) {
      // Fallback : ordre BM25, tronqué à la limite demandée (pas aux 24 candidats).
      expect(first.body.data.map((hit) => hit.id)).toEqual(["FR-chunk-1", "FR-chunk-2"]);
      expect(second.body.data.map((hit) => hit.id)).toEqual(["FR-chunk-1", "FR-chunk-2"]);
    }
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });
});

/**
 * Pack FR minimal (chunks.jsonl) avec 3 chunks dont le score BM25 décroît :
 * c1 (citation+titre+texte) > c2 (titre+texte) > c3 (texte seul).
 */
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
  const base = {
    jurisdictionId: "FR",
    sourceId: "legifrance",
    sourceKind: "statute",
    codeTitle: "Code civil",
  };
  const chunks = [
    {
      ...base,
      id: "FR-chunk-1",
      documentId: "LEGIARTI000000000001",
      title: "Contrat de vente",
      citation: "Code civil, art. 1101 - contrat",
      url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000000000001",
      text: "Le contrat de vente engage le vendeur et acheteur.",
    },
    {
      ...base,
      id: "FR-chunk-2",
      documentId: "LEGIARTI000000000002",
      title: "Le contrat",
      citation: "Code civil, art. 1102",
      url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000000000002",
      text: "Le contrat est un accord de volontes entre deux personnes.",
    },
    {
      ...base,
      id: "FR-chunk-3",
      documentId: "LEGIARTI000000000003",
      title: "Liberte contractuelle",
      citation: "Code civil, art. 1103",
      url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000000000003",
      text: "Le contrat oblige les parties a executer leurs obligations.",
    },
  ];
  await writeFile(join(packDir, "chunks.jsonl"), jsonl(chunks));
}

function jsonl(rows: readonly unknown[]): string {
  return `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`;
}

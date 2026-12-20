import type { PraxiaDocumentChunk, PraxiaEvidenceHit } from "./document-model.js";

export interface CaseVectorRetriever {
  upsertChunks(chunks: PraxiaDocumentChunk[]): Promise<void>;
  search(args: { caseId: string; query: string; limit: number }): Promise<PraxiaEvidenceHit[]>;
}

export function createNullVectorRetriever(): CaseVectorRetriever {
  return {
    upsertChunks() { return Promise.resolve(); },
    search() { return Promise.resolve([]); },
  };
}

export function reciprocalRankFusion(
  ftsHits: PraxiaEvidenceHit[],
  vectorHits: PraxiaEvidenceHit[],
  k = 60,
): PraxiaEvidenceHit[] {
  const scores = new Map<string, { hit: PraxiaEvidenceHit; score: number }>();

  for (let i = 0; i < ftsHits.length; i++) {
    const hit = ftsHits[i]!;
    const rrf = 1 / (k + i + 1);
    const existing = scores.get(hit.chunkId);
    if (existing) {
      existing.score += rrf;
    } else {
      scores.set(hit.chunkId, { hit: { ...hit, retrievalMode: "hybrid" }, score: rrf });
    }
  }

  for (let i = 0; i < vectorHits.length; i++) {
    const hit = vectorHits[i]!;
    const rrf = 1 / (k + i + 1);
    const existing = scores.get(hit.chunkId);
    if (existing) {
      existing.score += rrf;
      existing.hit.retrievalMode = "hybrid";
    } else {
      scores.set(hit.chunkId, { hit: { ...hit, retrievalMode: "hybrid" }, score: rrf });
    }
  }

  return Array.from(scores.values())
    .sort((a, b) => b.score - a.score)
    .map((entry) => ({ ...entry.hit, score: entry.score }));
}

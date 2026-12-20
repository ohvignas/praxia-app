// Local cross-encoder reranker (premium retrieval quality).
//
// After hybrid retrieval (FTS5 + vector → RRF), a cross-encoder re-scores each
// (query, passage) pair jointly — far more accurate than the bi-encoder/keyword
// signals that produced the candidate list. Adaptateur fin au-dessus du cœur
// partagé `rerank/text-reranker.ts` (même modèle que la recherche bibliothèque,
// chargé une seule fois).
//
// Fail-safe: if the model can't load, rerank() returns the input order
// (truncated) so retrieval keeps working.

import { createTextReranker } from "../rerank/text-reranker.js";
import type { PraxiaEvidenceHit } from "./document-model.js";

export interface CaseReranker {
  /** Re-order hits by cross-encoder relevance, return the best `topK`. */
  rerank(query: string, hits: PraxiaEvidenceHit[], topK: number): Promise<PraxiaEvidenceHit[]>;
}

export function createCaseReranker(): CaseReranker {
  const textReranker = createTextReranker();
  return {
    async rerank(query: string, hits: PraxiaEvidenceHit[], topK: number): Promise<PraxiaEvidenceHit[]> {
      if (hits.length <= 1) return hits.slice(0, topK);
      try {
        // L'index sert d'identifiant stable (les hits n'ont pas d'id unique garanti).
        const ranked = await textReranker.rank(
          query,
          hits.map((hit, i) => ({ id: String(i), text: hit.snippet })),
        );
        const scoreByIndex = new Map(ranked.map((entry) => [entry.id, entry.score]));
        return hits
          .map((hit, i) => ({
            ...hit,
            score: scoreByIndex.get(String(i)) ?? 0,
            retrievalMode: "reranked" as const,
          }))
          .sort((a, b) => b.score - a.score)
          .slice(0, topK);
      } catch {
        // Model unavailable — keep the upstream (RRF) ordering.
        return hits.slice(0, topK);
      }
    },
  };
}

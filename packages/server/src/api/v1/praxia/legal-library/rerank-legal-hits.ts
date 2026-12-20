import type { TextReranker } from "../rerank/text-reranker.js";

// Largeur de la fenêtre de candidats quand un reranker est présent : on élargit
// pour laisser le cross-encoder repêcher des hits mal classés en amont. 100 (et
// non 50/24) : mesuré sur le pack FR réel, avec le match-query « termes-cœur en
// AND » (cf. buildAndMatchQuery), des articles pertinents du Code du travail
// restent classés tard DANS l'ensemble AND — ex. « licenciement faute grave » →
// L1234-1 à la 79e position. Une fenêtre < 79 les laisserait hors de portée du
// reranker. Les hits sont des snippets courts → reranker 100 reste rapide.
export const LEGAL_RERANK_CANDIDATES = 100;

// Avertir UNE fois par process si le reranker échoue (sinon une panne de modèle
// spammerait les logs à chaque recherche).
let warnedLegalRerankFailure = false;

/**
 * Réordonne des hits FTS5/BM25 par un reranker cross-encoder, puis tronque à
 * `limit`. Logique partagée entre la route HTTP « Bibliothèque » et le chemin
 * de l'agent (outil `chercher_bibliotheque_juridique`).
 *
 * Fail-safe : pas de reranker, ≤ 1 hit, ou échec du reranker → ordre BM25
 * conservé (jamais d'échec de recherche). Un candidat ignoré par le reranker
 * reste servi (en queue, ordre BM25).
 */
export async function rerankLegalHits<T extends { id: string; text: string }>(
  reranker: TextReranker | undefined,
  query: string,
  hits: T[],
  limit: number,
): Promise<T[]> {
  if (!reranker || hits.length <= 1) return hits.slice(0, limit);
  try {
    const ranked = await reranker.rank(
      query,
      hits.map((hit) => ({ id: hit.id, text: hit.text })),
    );
    const byId = new Map(hits.map((hit) => [hit.id, hit]));
    const reordered: T[] = [];
    for (const entry of ranked) {
      const hit = byId.get(entry.id);
      if (hit !== undefined) {
        reordered.push(hit);
        byId.delete(entry.id);
      }
    }
    // Défensif : un candidat ignoré par le reranker reste servi (ordre BM25).
    for (const hit of hits) {
      if (byId.has(hit.id)) reordered.push(hit);
    }
    return reordered.slice(0, limit);
  } catch (error) {
    if (!warnedLegalRerankFailure) {
      warnedLegalRerankFailure = true;
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[legal-library] reranker indisponible — ordre BM25 conservé : ${message}`);
    }
    return hits.slice(0, limit);
  }
}

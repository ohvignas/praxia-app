import type { LocalModel, ModelCard } from "@praxia/model-selector/public";

/**
 * Phrase RAG/intelligence d'une carte modèle, partagée par l'onboarding et la
 * page Réglages → Modèle (copie identique). Étude perf RAG mesurée 2026-06-14 :
 * Praxia est une app RAG permanente où le PREFILL domine. Les qwen ont un prefill
 * ~3× plus rapide que les gemma → recommandés pour la recherche ; les gemma sont
 * « plus poussés » mais plus lents en recherche (option intelligence).
 */
export function modelCardRagLine(card: { kind: ModelCard["kind"]; model: LocalModel }): string {
  if (card.model.family === "gemma") return "Plus poussé, mais plus lent pour chercher dans vos pièces.";
  if (card.kind === "balanced") return "Rapide en recherche, recommandé.";
  return "Rapide en recherche.";
}

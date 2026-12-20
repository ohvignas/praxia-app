export type VectorSearchMode = "off" | "bge-m3";

// Vecteurs ACTIFS PAR DÉFAUT : l'app packagée (qui bundle dev-server.ts) ne
// posait jamais PRAXIA_CASE_VECTOR_SEARCH → la prod tournait en FTS5 seul.
// Opt-out explicite avec PRAXIA_CASE_VECTOR_SEARCH=off ; au pire, une panne
// d'Ollama au moment de la requête replie sur FTS5 (cf. case-retrieval.ts).
export function resolveVectorSearchMode(env: NodeJS.ProcessEnv): VectorSearchMode {
  const value = env.PRAXIA_CASE_VECTOR_SEARCH?.trim().toLowerCase();
  if (value === "off") return "off";
  return "bge-m3";
}

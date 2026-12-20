/**
 * Reciprocal Rank Fusion — primitive de fusion de rangs (pure, sans I/O).
 *
 * Hissée depuis cases/vector-retrieval.ts:15 (qui reste, typé évidence) pour que
 * la recherche bibliothèque fusionne FTS-AND et dense sans dépendre du package
 * serveur. Générique : la clé d'identité et le type d'item sont fournis par
 * l'appelant. Le score d'un item = somme sur chaque classement de 1/(k + rang),
 * rang étant 0-indexé. Un id présent dans plusieurs classements additionne ses
 * contributions (c'est tout l'intérêt). On garde la PREMIÈRE instance d'item
 * rencontrée pour cet id (les rangs ultérieurs n'ajoutent que du score).
 *
 * `k` (défaut 60) amortit la domination des tout premiers rangs : la valeur
 * standard de la littérature (Cormack et al. 2009).
 */
export function reciprocalRankFusion<T>(
  rankings: ReadonlyArray<ReadonlyArray<T>>,
  getId: (item: T) => string,
  k = 60,
): Array<{ item: T; score: number }> {
  const fused = new Map<string, { item: T; score: number }>();
  for (const ranking of rankings) {
    for (let rank = 0; rank < ranking.length; rank++) {
      const item = ranking[rank]!;
      const id = getId(item);
      const contribution = 1 / (k + rank + 1);
      const existing = fused.get(id);
      if (existing) {
        existing.score += contribution;
      } else {
        fused.set(id, { item, score: contribution });
      }
    }
  }
  return [...fused.values()].sort((left, right) => right.score - left.score);
}

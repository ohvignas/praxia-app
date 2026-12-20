/** « Aucune pièce », « 1 pièce », « 2 pièces » (accord français, jamais « pièce(s) »). */
export function formatPieceCount(n: number): string {
  if (n <= 0) return "Aucune pièce";
  return n === 1 ? "1 pièce" : `${n} pièces`;
}

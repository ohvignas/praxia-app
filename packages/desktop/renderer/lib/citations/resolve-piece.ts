export type PieceResolution = { status: "found"; documentId: string } | { status: "ambiguous" | "unknown" };

/**
 * Retrouve la pièce citée par son nom. Jamais de choix au hasard : deux pièces
 * de même nom → « ambiguous », aucune → « unknown » (la pastille n'ouvre rien).
 */
export function resolvePieceLabel(
  label: string,
  docs: Array<{ id: string; originalName: string }>,
): PieceResolution {
  const wanted = label.trim();
  const pick = (matches: Array<{ id: string }>): PieceResolution | null => {
    if (matches.length === 1 && matches[0]) return { status: "found", documentId: matches[0].id };
    return matches.length > 1 ? { status: "ambiguous" } : null;
  };
  return (
    pick(docs.filter((d) => d.originalName === wanted)) ??
    pick(docs.filter((d) => d.originalName.trim().toLowerCase() === wanted.toLowerCase())) ?? {
      status: "unknown",
    }
  );
}

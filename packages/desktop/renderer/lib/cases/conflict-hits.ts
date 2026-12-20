import type { ConflictHit } from "@/lib/api/conflicts";

/** Ce que le serveur accepte d'enregistrer sur l'affaire (server `MAX_CONFLICT_HITS`). */
export const MAX_CONFLICT_HITS = 20;

/** Du plus fort au plus faible : un client du cabinet face à nous, puis une partie adverse, un avocat, une pièce. */
const STRENGTH: Record<ConflictHit["kind"], number> = { client: 0, partie_adverse: 1, avocat_adverse: 2, piece: 3 };

/**
 * Un conflit = un nom (ou une pièce) trouvé, quelles que soient les affaires où il apparaît. Un client du cabinet est
 * reconnu par son identifiant quand le serveur le donne : deux clients homonymes restent deux conflits.
 */
export function conflictKey(hit: ConflictHit): string {
  return hit.kind === "client" && hit.clientId ? `client\u0000id:${hit.clientId}` : `${hit.kind}\u0000${hit.label}`;
}

export function countConflicts(hits: readonly ConflictHit[]): number {
  return new Set(hits.map(conflictKey)).size;
}

/**
 * Dédoublonne, trie du plus fort au plus faible (tri stable). `field` (champ saisi) : le même conflit trouvé par deux
 * champs (partie adverse et avocat adverse) reste une ligne par champ.
 */
export function sortConflictHits<T extends { hit: ConflictHit; field?: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const unique = items.filter(({ hit, field }) => {
    const key = `${conflictKey(hit)}\u0000${hit.caseId ?? ""}\u0000${field ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique
    .map((item, i) => ({ item, i }))
    .sort((a, b) => STRENGTH[a.item.hit.kind] - STRENGTH[b.item.hit.kind] || a.i - b.i)
    .map(({ item }) => item);
}

export function keepConflictHits(hits: readonly ConflictHit[]): { hits: ConflictHit[]; total: number; dropped: number } {
  const sorted = sortConflictHits(hits.map((hit) => ({ hit }))).map(({ hit }) => hit);
  const kept = sorted.slice(0, MAX_CONFLICT_HITS);
  return { hits: kept, total: sorted.length, dropped: sorted.length - kept.length };
}

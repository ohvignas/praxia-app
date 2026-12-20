/**
 * Persona d'agent (Phase 4, Option A) : quand l'utilisateur sélectionne un agent
 * du builder (/team), on ADOPTE ses instructions (son `system_prompt`) en les
 * préfixant au prompt de base. On N'EXÉCUTE PAS le graphe de l'agent (= chantier
 * séparé, Option B) — c'est « parler à cet agent » via ses instructions.
 *
 * Helper pur (aucune dépendance I/O) → testable directement.
 */
export function agentSystemFor(
  def: { name: string; system_prompt: string } | null,
  baseSystem: string,
): string {
  if (!def) return baseSystem;
  return `${baseSystem}\n\nTu agis selon l'agent « ${def.name} » défini par l'avocat :\n${def.system_prompt}`;
}

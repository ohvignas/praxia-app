/**
 * Règle « la bibliothèque juridique sert à chercher » : elle ne reçoit que des termes de recherche (notion, article,
 * arrêt), jamais une phrase de l'avocat ni un fait du dossier. Partagée par l'outil de l'assistant et le nœud
 * `legifrance` des agents. L'écran Bibliothèque (l'avocat tape lui-même sa recherche) n'est pas concerné.
 */
export const LEGAL_QUERY_MAX_CHARS = 120;
/** Codes d'erreur rendus quand la requête est refusée avant tout envoi. */
export const LEGAL_QUERY_TOO_LONG = "requete_trop_longue";
export const LEGAL_QUERY_EMPTY = "requete_vide";

export type LegalQueryProblem = typeof LEGAL_QUERY_TOO_LONG | typeof LEGAL_QUERY_EMPTY;

/** Problème de la requête (espaces de bord retirés), ou null si elle peut partir. */
export function legalQueryProblem(query: string): LegalQueryProblem | null {
  const q = query.trim();
  if (q === "") return LEGAL_QUERY_EMPTY;
  return q.length > LEGAL_QUERY_MAX_CHARS ? LEGAL_QUERY_TOO_LONG : null;
}

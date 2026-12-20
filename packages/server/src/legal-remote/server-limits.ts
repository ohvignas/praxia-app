// Bornes du serveur juridique nommées dans un refus (`limit: {name, max}`), et clés servies que l'app ne peut pas envoyer
// telles quelles : messages clairs pour l'agent et pour l'écran, jamais « réponse inutilisable » ni « identifiant invalide ».
import { ApiErrorLimitV1 } from "@praxia/legal-api-contract";
import { isSendableDocumentId } from "./read-document";
import type { ServedKeys } from "./served-keys";

export type ServerLimit = ApiErrorLimitV1;

/** Borne nommée dans le corps d'un refus 400/413, si le serveur l'a jointe. */
export function readServerLimit(json: unknown): ServerLimit | undefined {
  const parsed = ApiErrorLimitV1.safeParse((json as { limit?: unknown } | null)?.limit);
  return parsed.success ? parsed.data : undefined;
}

function describe(l: ServerLimit): string {
  switch (l.name) {
    case "kMax":
      return `${l.max} résultats par recherche au plus`;
    case "queryChars":
      return `${l.max} caractères par question au plus`;
    case "getIdsMax":
      return `${l.max} identifiants par lecture au plus`;
    case "bodyBytes":
      return `${l.max} octets par demande au plus`;
    case "searchBatchKSum":
      return `${l.max} résultats au total pour un lot de recherches au plus`;
  }
}

export function limitAgentMessage(l: ServerLimit): string {
  return `La demande dépasse une borne du serveur juridique (${describe(l)}). Réduis-la en conséquence (moins de résultats, question plus courte, moins d'identifiants ou de recherches) et réessaie.`;
}

export function limitScreenMessage(l: ServerLimit): string {
  return `Cette recherche dépasse une limite du serveur juridique (${describe(l)}). Raccourcissez-la ou demandez moins de résultats.`;
}

/** Clé de document au format du serveur (`<source>:<identifiant>`). */
const SERVER_KEY_RE = /^([a-z][a-z0-9-]{1,20}):[A-Za-z0-9][A-Za-z0-9_.:@-]{0,150}$/;
/**
 * Sources dont l'app connaît la forme stricte d'identifiant (`isClientDocumentId`) : une clé mal formée de ces sources
 * reste « invalide ». Toute autre source servie (`ja:`, `boi:`, `qe:`…) se lit par une clé que le serveur a rendue.
 */
const STRICT_PREFIXES: ReadonlySet<string> = new Set([
  "legi", "kali", "lf-constit", "constit", "jade", "capp", "inca", "juri", "cass", "judilibre", "judilibre-cc", "judilibre-ca", "judilibre-tj", "judilibre-tcom",
  "cnil", "dole", "jorf", "acco",
]);

/**
 * Préfixe d'une clé du serveur qui ne peut pas partir telle quelle (ni forme stricte, ni clé rendue par le serveur dans
 * ce processus : `served`), sinon `null`. Une clé mal formée d'une source à forme stricte n'est pas concernée : elle est
 * « invalide ».
 */
export function unreadableServerKeyPrefix(id: string, served?: ServedKeys): string | null {
  const key = id.trim();
  const prefix = SERVER_KEY_RE.exec(key)?.[1] ?? null;
  if (prefix === null || STRICT_PREFIXES.has(prefix)) return null;
  return isSendableDocumentId(key, served) ? null : prefix;
}

export function notReadableMessage(prefix: string): string {
  return `Ce document (clé « ${prefix}: ») n'a pas été rendu par le serveur juridique dans cette session : l'app ne lit par identifiant que les clés rendues par une recherche, une lecture ou des citations, et les identifiants officiels (LEGIARTI, KALIARTI, JURITEXT, CETATEXT, CONSTEXT, CNILTEXT…). Relance la recherche et passe l'\`id\` du résultat tel quel, sans l'écrire de mémoire, ou lis le document avec lire_documents à partir de ses officialIds.`;
}

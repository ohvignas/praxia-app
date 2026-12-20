// Adaptateur « serveur juridique » derrière `searchLegalLibrary` de l'outil agent
// `chercher_bibliotheque_juridique`. Garde EXACTEMENT la forme de résultat du pack local
// (`{ citation, title, snippet, url? }`) pour que la garde des citations en aval ne change pas.
import { createRemoteLegalLibrary, remoteLegalErrorMessage, type RemoteLegalLibrary } from "./client";
import { resolveLegalApiConfig, type LegalApiConfig } from "./config";
import { CASE_NUMBER_REFUSED, hasCaseNumber } from "./case-numbers";
import { prepareLegalQuery, type PrepareDeps } from "./prepare-query";
import { createRemoteDocumentReader, isSendableDocumentId, type RemoteDocumentResult } from "./read-document";
import { createServedKeys, type ServedKeys } from "./served-keys";
import type { LegalArticleRead } from "../api/v1/praxia/agent/tool-deps";
import { createRemoteNavigation, type RemoteNavigation } from "./navigation";
import { createLegalNavigationTools, type LegalNavigationTools } from "./navigation-agent";
import { NAVIGATION_ID_SCHEMES, type NavigationIdent } from "./navigation";
import { limitAgentMessage, notReadableMessage, unreadableServerKeyPrefix, type ServerLimit } from "./server-limits";

export interface LegalLibraryResult {
  /** Identifiant du document sur le serveur : à passer à `lire_article` pour lire l'article entier. */
  id?: string;
  citation: string;
  title: string;
  snippet: string;
  url?: string;
  articleNumber?: string;
  /** Lot de recherches seulement : identifiants officiels (schémas acceptés par lire_documents), à passer tels quels. */
  officialIds?: NavigationIdent[];
}

/** Erreur à message clair, destinée à l'agent (aucun secret, aucune donnée de la question). */
export class LegalLibraryUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LegalLibraryUnavailableError";
  }
}

/** Motif d'un échec de recherche en ligne : erreur du client distant, ou refus d'envoyer la question. */
export type RemoteSearchFailure = Parameters<typeof remoteLegalErrorMessage>[0];

export interface RemoteSearchInput {
  query: string;
  limit?: number;
  /** Plafond de résultats (défaut 10 : l'assistant ; l'écran de la bibliothèque en demande davantage). */
  maxLimit?: number;
  /** Seuls filtres traduits vers le serveur : dates de début et de fin (AAAA-MM-JJ). */
  filters?: { from?: string; to?: string };
  /**
   * Requête fabriquée par le poste (générations d'une affaire) : si la préparation retire ou change quoi que ce soit,
   * rien n'est envoyé. Jamais de requête « nettoyée » : un nom détecté signifie que la fabrication a failli.
   */
  refuseIfRedacted?: boolean;
}

export type RemoteSearchOutcome =
  | {
      ok: true;
      results: LegalLibraryResult[];
      baseVersion: string;
      /** Question réellement envoyée, après retrait des noms et données personnelles. */
      sentQuery: string;
      /** Nombre d'éléments retirés de la question avant l'envoi (0 : envoyée telle quelle). */
      removedCount: number;
      /**
       * Par résultat, dans le même ordre (écran de la bibliothèque) : extrait sans la mention de période, cette mention à
       * part, et ce qui a trouvé le résultat (`["citation"]` seul : référence exacte reconnue, sans recherche plein texte).
       */
      details?: Array<{ snippet: string; notice: string | null; matchedBy: readonly string[] }>;
    }
  | { ok: false; error: RemoteSearchFailure; limit?: ServerLimit; retryAfterSec?: number };

/**
 * Recherche en ligne, sans exception : la question est pseudonymisée (ou refusée) AVANT tout envoi, puis seuls la
 * question préparée, le nombre de résultats et les dates partent vers le serveur. Rend le motif d'un échec tel quel,
 * pour que chaque appelant (assistant, écran de la bibliothèque) écrive son propre message.
 */
export function createRemoteLegalSearchRaw(
  lib: RemoteLegalLibrary,
  deps: PrepareDeps = {},
): (input: RemoteSearchInput) => Promise<RemoteSearchOutcome> {
  return async ({ query, limit, maxLimit, filters, refuseIfRedacted }) => {
    const prepared = await prepareLegalQuery(query, deps);
    if (!prepared.ok) return { ok: false, error: prepared.reason };
    if (refuseIfRedacted === true && (prepared.removedCount > 0 || prepared.query !== query)) {
      return { ok: false, error: "possible_name" };
    }
    // Un nom a été retiré et il ne reste que des mots sans portée (« arrêt », « loi ») : rien n'est envoyé. Chercher
    // « arrêt » à la place de « arrêt Blanco » rendrait des résultats sans rapport avec la question.
    if (prepared.removedCount > 0 && isMeaninglessQuery(prepared.query)) return { ok: false, error: "name_only" };
    const dates = { ...(filters?.from ? { from: filters.from } : {}), ...(filters?.to ? { to: filters.to } : {}) };
    const res = await lib.search(prepared.query, {
      k: Math.min(Math.max(limit ?? 5, 1), maxLimit ?? 10),
      ...(Object.keys(dates).length > 0 ? { filters: dates } : {}),
    });
    if (!res.ok) {
      return {
        ok: false,
        error: res.error,
        ...(res.limit ? { limit: res.limit } : {}),
        ...(res.retryAfterSec !== undefined ? { retryAfterSec: res.retryAfterSec } : {}),
      };
    }
    return {
      ok: true,
      baseVersion: res.data.baseVersion,
      results: res.data.hits.map(toLibraryResult),
      details: res.data.hits.map((h) => ({ snippet: h.snippet, notice: h.notice, matchedBy: h.matchedBy })),
      sentQuery: prepared.query,
      removedCount: prepared.removedCount,
    };
  };
}

/** Mots qui, seuls, ne désignent rien à chercher (ce qui reste de « arrêt Blanco » une fois le nom retiré). */
const EMPTY_WORDS: ReadonlySet<string> = new Set([
  "arrêt", "arrêts", "arret", "arrets", "loi", "lois", "jurisprudence", "jurisprudences", "décision", "décisions", "decision",
  "decisions", "décret", "décrets", "decret", "decrets", "ordonnance", "ordonnances", "affaire", "affaires", "société",
  "societe", "sociétés", "societes", "cour", "tribunal", "conseil", "cass", "avis", "jugement", "jugements", "texte", "textes",
  "le", "la", "les", "l", "de", "du", "des", "d", "un", "une", "et", "ou", "à", "a", "au", "aux", "en", "sur", "pour", "par", "dans", "c", "contre",
]);

/** Vrai si la requête ne contient plus aucun mot porteur de sens juridique. */
export function isMeaninglessQuery(query: string): boolean {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0);
  return words.every((w) => EMPTY_WORDS.has(w));
}

/** Résultats de l'assistant, avec un avertissement quand la question envoyée n'est pas celle qui a été posée. */
export type LegalLibraryResults = LegalLibraryResult[] & { notice?: string };

/** Avertissement destiné au modèle : la recherche n'a pas porté sur la question de l'avocat. */
export function removedForAgentNotice(sentQuery: string): string {
  return `Un nom propre ou une donnée personnelle a été retiré de la requête avant l'envoi : la recherche a porté sur « ${sentQuery} », pas sur la question telle qu'elle a été posée. Dis-le à l'avocat, et ne présente pas ces résultats comme répondant à sa question si le nom retiré en était l'objet.`;
}

export function createRemoteLegalSearch(
  lib: RemoteLegalLibrary,
  deps: PrepareDeps = {},
): (input: { query: string; limit?: number }) => Promise<LegalLibraryResults> {
  const raw = createRemoteLegalSearchRaw(lib, deps);
  return async ({ query, limit }) => {
    // Assistant : un numéro de dossier ne sort pas (origine inconnue : question de l'avocat ou pièce du dossier).
    if (hasCaseNumber(query)) throw new LegalLibraryUnavailableError(CASE_NUMBER_REFUSED);
    const res = await raw({ query, ...(limit !== undefined ? { limit } : {}) });
    if (!res.ok) throw new LegalLibraryUnavailableError(res.limit ? limitAgentMessage(res.limit) : remoteLegalErrorMessage(res.error));
    const results: LegalLibraryResults = [...res.results];
    if (res.removedCount > 0) results.notice = removedForAgentNotice(res.sentQuery);
    return results;
  };
}

type RemoteHit = Extract<Awaited<ReturnType<RemoteLegalLibrary["search"]>>, { ok: true }>["data"]["hits"][number];

export function toLibraryResult(h: RemoteHit): LegalLibraryResult {
  return ({
      id: h.id,
      citation: h.citation,
      title: h.title,
      snippet: h.notice ? `${h.snippet} — ${h.notice}` : h.snippet,
      url: h.url,
      // Numéro d'article officiel renvoyé par le serveur : source vérifiable pour la garde des citations.
      ...(h.articleNumber ? { articleNumber: h.articleNumber } : {}),
  });
}

/**
 * Résultat d'un lot de recherches (chercher_lot_juridique) : celui de `toLibraryResult`, plus les identifiants officiels
 * lisibles par lire_documents (schémas publiés seulement), pour que l'agent ne les écrive pas de mémoire. La forme de
 * chercher_bibliotheque_juridique reste celle du pack local.
 */
export function toLibraryResultWithIds(h: RemoteHit): LegalLibraryResult {
  const ids = officialIdsOf(h);
  return { ...toLibraryResult(h), ...(ids.length > 0 ? { officialIds: ids } : {}) };
}

const OFFICIAL_IDS_MAX = 5;
function officialIdsOf(h: RemoteHit): NavigationIdent[] {
  const schemes: readonly string[] = NAVIGATION_ID_SCHEMES;
  return h.officialIds
    .filter((o): o is NavigationIdent => schemes.includes(o.scheme))
    .slice(0, OFFICIAL_IDS_MAX)
    .map((o) => ({ scheme: o.scheme, value: o.value }));
}

/**
 * Lecture d'un article entier (outil `lire_article`). Le texte renvoyé vient du serveur : c'est lui qui
 * permet à la garde des citations de vérifier un chiffre situé au-delà de l'extrait de 300 caractères.
 * Ne lève jamais : une panne devient `{ found: false, message }` (message clair, sans détail technique).
 */
export function createRemoteArticleReader(
  read: (id: string) => Promise<RemoteDocumentResult>,
  served?: ServedKeys,
): (input: { id: string }) => Promise<LegalArticleRead> {
  return async ({ id }) => {
    // Clé servie sans forme stricte (`ja:`, `boi:`…) jamais rendue par le serveur : le dire, plutôt que « identifiant invalide ».
    const prefix = unreadableServerKeyPrefix(id, served);
    if (prefix !== null) return { found: false, message: notReadableMessage(prefix) };
    const res = await read(id);
    if (!res.ok) {
      return {
        found: false,
        message:
          res.error === "not_found"
            ? "Article introuvable sur la bibliothèque juridique en ligne : vérifie l'identifiant renvoyé par chercher_bibliotheque_juridique."
            : res.error === "invalid_request"
              ? "Identifiant d'article invalide : passe l'identifiant `id` renvoyé par chercher_bibliotheque_juridique."
              : remoteLegalErrorMessage(res.error),
        failure: res.error,
        ...(res.retryAfterSec !== undefined ? { retryAfterSec: res.retryAfterSec } : {}),
      };
    }
    const d = res.data;
    served?.remember([d.id]);
    return {
      found: true,
      id: d.id,
      legifranceId: d.legifranceId,
      citation: d.citation,
      title: d.title,
      ...(d.articleNumber ? { articleNumber: d.articleNumber } : {}),
      versionDate: d.versionDate,
      url: d.url,
      text: d.text,
      truncated: d.truncated,
      ...(d.notice ? { notice: d.notice } : {}),
    };
  };
}

export interface RemoteLegalSearchService {
  /** Vrai si un jeton est disponible (relu au plus chaque minute). */
  available(): Promise<boolean>;
  search(input: { query: string; limit?: number }): Promise<LegalLibraryResult[]>;
  /** Même recherche, sans exception, avec le motif d'échec brut (écran de la bibliothèque). */
  searchRaw(input: RemoteSearchInput): Promise<RemoteSearchOutcome>;
  /** Texte complet d'un article du serveur (outil `lire_article`). */
  readArticle(input: { id: string }): Promise<LegalArticleRead>;
  /** Navigation (références, lot de recherches, lecture groupée, citations) : outils de l'assistant. */
  navigation?: LegalNavigationTools;
  /** Citations d'un document, sans exception (écran de la bibliothèque). */
  citations?: RemoteNavigation["citations"];
  /**
   * Vrai si le lecteur peut ouvrir ce document par son identifiant : forme officielle stricte, ou clé rendue par le serveur
   * dans ce processus (recherche, lecture, citations). Absent : formes strictes seulement.
   */
  isReadable?: (id: string) => boolean;
  /** « Décisions qui citent cet article » annoncé par le serveur (`/health`) ; jamais d'exception. */
  citingDecisionsAvailable?: RemoteNavigation["citingDecisionsAvailable"];
}

/**
 * Service de recherche distante si l'URL est valide (sinon `null`). L'outil n'est exposé
 * que si `available()` est vrai (jeton présent) : sans jeton, comportement « pack absent ».
 */
export function createRemoteLegalSearchService(
  env: NodeJS.ProcessEnv = process.env,
  o: { config?: LegalApiConfig | null; fetchImpl?: typeof fetch; prepare?: PrepareDeps } = {},
): RemoteLegalSearchService | null {
  const config = o.config !== undefined ? o.config : resolveLegalApiConfig(env);
  if (!config) return null;
  // Clés rendues par le serveur, partagées par l'écran de la bibliothèque et l'assistant : seules clés sans forme stricte
  // (`ja:`, `boi:`, `qe:`…) qui peuvent repartir vers le serveur pour être lues.
  const served = createServedKeys();
  const remote = createRemoteLegalLibrary({ config, ...(o.fetchImpl ? { fetchImpl: o.fetchImpl } : {}) });
  const lib: RemoteLegalLibrary = {
    ...remote,
    search: async (...args) => {
      const res = await remote.search(...args);
      if (res.ok) served.remember(res.data.hits.map((h) => h.id));
      return res;
    },
  };
  const search = createRemoteLegalSearch(lib, o.prepare ?? {});
  const searchRaw = createRemoteLegalSearchRaw(lib, o.prepare ?? {});
  const readArticle = createRemoteArticleReader(
    createRemoteDocumentReader({ config, served, ...(o.fetchImpl ? { fetchImpl: o.fetchImpl } : {}) }),
    served,
  );
  const nav = createRemoteNavigation({ config, served, ...(o.fetchImpl ? { fetchImpl: o.fetchImpl } : {}) });
  return {
    // Outil exposé si un jeton est en main, si un refus est à expliquer (abonnement résilié, impayé…) ou si une
    // licence est connue. Aucune licence sur ce poste : pas d'outil, comme avant (« pack absent »).
    // Source IPC : lecture d'état, sans jamais appeler le portail (le jeton n'est demandé qu'à une vraie recherche).
    available: async () => (config.token.ready ? config.token.ready() : (await config.token.get()) !== null),
    search,
    searchRaw,
    readArticle,
    navigation: createLegalNavigationTools(nav, o.prepare ?? {}, served),
    citations: nav.citations,
    citingDecisionsAvailable: nav.citingDecisionsAvailable,
    isReadable: (id) => isSendableDocumentId(id.trim(), served),
  };
}

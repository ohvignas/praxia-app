// Outils de navigation de l'assistant (plan 02 t2, PR 5), au-dessus du client `navigation.ts`.
//
// - Chaque terme passe par `prepareLegalQuery` AVANT tout envoi (noms et données personnelles retirés ou refus).
// - Ne lève jamais : un échec devient `error` (message clair pour l'agent, sans détail technique ni secret).
// - Sorties courtes : citation, titre, texte et identifiants seulement (la garde des citations ne lit que `citation`,
//   `title`, `snippet` et `text`, sous `results` ou `documents`).
import { GetRequestV1, type DocumentV1, type GetResponseV1, type SearchBatchItemV1 } from "@praxia/legal-api-contract";
import { errorForStatus, remoteLegalErrorMessage } from "./client";
import { NAVIGATION_ID_SCHEMES, navigationErrorMessage, type NavigationIdent, type NavigationRef, type RemoteNavigation } from "./navigation";
import { isClientDocumentId } from "./read-document";
import { createServedKeys, type ServedKeys } from "./served-keys";
import { CASE_NUMBER_REFUSED, hasCaseNumber } from "./case-numbers";
import { prepareLegalQuery, type PrepareDeps, type PreparedQuery } from "./prepare-query";
import { isMeaninglessQuery, removedForAgentNotice, toLibraryResultWithIds, type LegalLibraryResult } from "./remote-search";
import { limitAgentMessage, notReadableMessage, unreadableServerKeyPrefix, type ServerLimit } from "./server-limits";

export interface ResolvedReference {
  id: string;
  citation: string;
  confidence: "exact" | "ambiguous";
  notice?: string;
}
export type ResolveReferenceOutput = { count: number; results: ResolvedReference[]; error?: string };

export type BatchSearchEntry =
  | { query: string; count: number; results: LegalLibraryResult[]; avertissement?: string }
  | { query: string; error: string };
export interface BatchSearchOutput {
  results: BatchSearchEntry[];
}

export interface ReadDocument {
  id: string;
  citation: string;
  title: string;
  url: string;
  articleNumber: string | null;
  validFrom: string | null;
  validTo: string | null;
  text: string;
  truncated: boolean;
  notice?: string;
}
/** Identifiant qui désigne plusieurs œuvres : retiré de `notFound`, avec la marche à suivre. */
export interface AmbiguousIdent {
  identifiant: string;
  message: string;
}
/** `unread` : clés pas lues parce que la lecture s'est arrêtée en route (`error`) ; ni lues ni introuvables. */
export type ReadDocumentsOutput = {
  documents: ReadDocument[];
  notFound: string[];
  ambiguous?: AmbiguousIdent[];
  unread?: string[];
  error?: string;
};

export type CitationEntry =
  | { id: string; citation: string; type: string; origin: "producer" | "extraction" }
  | { reference: string; type: string; origin: "producer" | "extraction" };
export type CitationsOutput = { direction: "in" | "out"; truncated: boolean; results: CitationEntry[]; error?: string };

export interface LegalNavigationTools {
  resolveReference: (input: { reference: string }) => Promise<ResolveReferenceOutput>;
  searchBatch: (input: { queries: readonly string[]; limit?: number }) => Promise<BatchSearchOutput>;
  readDocuments: (input: { ids: readonly NavigationRef[]; full?: boolean }) => Promise<ReadDocumentsOutput>;
  citations: (input: { id: string; direction: "in" | "out"; limit?: number }) => Promise<CitationsOutput>;
}

const UNAVAILABLE = "La bibliothèque juridique est indisponible pour le moment. Réponds sans source vérifiée et signale-le à l'avocat.";

/** Texte complet (`full`) : 3 documents au plus par lecture (jusqu'à 20 000 caractères chacun côté serveur). */
export const READ_FULL_MAX = 3;

/** Extrait rendu sans `full` (même borne que batchGet côté serveur). */
const READ_EXTRACT_CHARS = 2000;

const UNKNOWN_KEY =
  "Clé inconnue : passe l'`id` d'un résultat tel que rendu par chercher_lot_juridique, resoudre_reference ou " +
  "citations_article, ou un identifiant officiel (`officialIds`), sans l'écrire de mémoire.";

const toReadDocument = (d: DocumentV1): ReadDocument => ({
  id: d.id,
  citation: d.citation,
  title: d.title,
  url: d.url,
  articleNumber: d.articleNumber,
  validFrom: d.validFrom,
  validTo: d.validTo,
  text: d.text,
  truncated: d.truncated,
  ...(d.notice ? { notice: d.notice } : {}),
});

/** Réponse batchGet : un identifiant ambigu n'est pas « introuvable », il se lit par `{ id }` après resoudre_reference. */
function fromBatchGet(data: GetResponseV1): ReadDocumentsOutput {
  const ambiguous = (data.ambiguous ?? []).map((a): AmbiguousIdent => ({
    identifiant: a.value,
    message: `${a.candidates} décisions portent cet identifiant : passe par resoudre_reference puis lis par { id }`,
  }));
  const ambiguousValues = new Set(ambiguous.map((a) => a.identifiant));
  return {
    documents: data.documents.map(toReadDocument),
    notFound: data.notFound.filter((v) => !ambiguousValues.has(v)),
    ...(ambiguous.length > 0 ? { ambiguous } : {}),
  };
}

/** Échec de navigation : la borne nommée par le serveur si elle l'est, sinon le message habituel. */
const failureMessage = (res: { error: Parameters<typeof navigationErrorMessage>[0]; limit?: ServerLimit }): string =>
  res.limit ? limitAgentMessage(res.limit) : navigationErrorMessage(res.error);

/** Requête d'un lot refusée : borne nommée, serveur occupé (file pleine, `retryAfterSec` court) ou statut. */
function itemErrorMessage(item: Exclude<SearchBatchItemV1, { status: 200 }>): string {
  if ("limit" in item && item.limit) return limitAgentMessage(item.limit);
  if (item.status === 429 && item.retryAfterSec !== undefined && item.retryAfterSec <= 5) return remoteLegalErrorMessage("busy");
  return remoteLegalErrorMessage(errorForStatus(item.status));
}

/** Une exception inattendue (jamais prévue : le client ne lève pas) ne casse pas le tour. */
async function safely<T>(f: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await f();
  } catch {
    return fallback;
  }
}

/**
 * `served` : clés rendues par le serveur (recherche, résolution, lecture, citations), partagées avec l'écran de la
 * bibliothèque (`served-keys.ts`). Une clé `ja:` porte un numéro de requête : elle ne part que si le serveur l'a rendue,
 * jamais écrite d'après le dossier.
 */
export function createLegalNavigationTools(nav: RemoteNavigation, deps: PrepareDeps = {}, served: ServedKeys = createServedKeys()): LegalNavigationTools {
  // Serveur dont batchGet refuse `{ id }` (400) : vu une fois, on lit les clés par GET sans retenter batchGet.
  // Réévalué dès qu'une autre `baseVersion` est vue (serveur rechargé, peut-être mis à jour).
  let legacyGet = false;
  let lastBase: string | null = null;
  const seenBase = (baseVersion: string): void => {
    if (baseVersion === lastBase) return;
    lastBase = baseVersion;
    legacyGet = false;
  };
  const remember = (ids: Iterable<string>): void => served.remember(ids);
  const readFailure = (res: { error: Parameters<typeof navigationErrorMessage>[0]; limit?: ServerLimit }): string =>
    res.error === "invalid_request"
      ? res.limit
        ? limitAgentMessage(res.limit)
        : "Identifiant refusé : passe des identifiants officiels de textes (LEGIARTI, LEGITEXT, JORFTEXT, ECLI, CELEX…) ou l'`id` d'un résultat, 10 au plus, jamais un numéro de pourvoi ou de requête."
      : failureMessage(res);

  /** Serveur plus ancien (batchGet sans `{ id }`) : identifiants officiels par batchGet, chaque clé par `GET /v1/document/:id`. */
  async function readLegacy(refs: readonly NavigationRef[], full: boolean): Promise<ReadDocumentsOutput> {
    const officials = refs.filter((r): r is NavigationIdent => !("id" in r));
    const keys = [...new Set(refs.flatMap((r) => ("id" in r ? [r.id] : [])))];
    const documents: ReadDocument[] = [];
    const notFound: string[] = [];
    const ambiguous: AmbiguousIdent[] = [];
    if (officials.length > 0) {
      const res = await nav.getDocuments(officials, full ? { full: true } : undefined);
      if (!res.ok) return { documents: [], notFound: [], error: readFailure(res) };
      seenBase(res.data.baseVersion);
      const got = fromBatchGet(res.data);
      documents.push(...got.documents);
      notFound.push(...got.notFound);
      ambiguous.push(...(got.ambiguous ?? []));
    }
    for (const [i, id] of keys.entries()) {
      const got = await nav.readDocument!(id);
      if (!got.ok) {
        // Inconnue, ou de forme que l'ancienne route GET ne lit pas (`/`, `.`) : introuvable, les autres sont gardés.
        if (got.error === "not_found" || got.error === "invalid_request") {
          notFound.push(id);
          continue;
        }
        // Arrêt en route (quota dépassé : jusqu'à 12 requêtes par appel) : ce qui est lu est rendu, le reste « non lu ».
        return {
          documents,
          notFound,
          ...(ambiguous.length > 0 ? { ambiguous } : {}),
          unread: keys.slice(i),
          error: readFailure(got),
        };
      }
      const d = got.data;
      seenBase(d.baseVersion);
      if (documents.some((x) => x.id === d.id)) continue;
      const text = full ? d.text : d.text.slice(0, READ_EXTRACT_CHARS);
      documents.push({
        id: d.id,
        citation: d.citation,
        title: d.title,
        url: d.url,
        articleNumber: d.articleNumber,
        validFrom: d.versionDate,
        // Absente de `GET /v1/document/:id` : inconnue ici (l'état de la version est dans `notice`).
        validTo: null,
        text,
        truncated: d.truncated || text.length < d.text.length,
        ...(d.notice ? { notice: d.notice } : {}),
      });
    }
    return { documents, notFound, ...(ambiguous.length > 0 ? { ambiguous } : {}) };
  }

  return {
    resolveReference: ({ reference }) =>
      safely(async (): Promise<ResolveReferenceOutput> => {
        if (hasCaseNumber(reference)) return { count: 0, results: [], error: CASE_NUMBER_REFUSED };
        const prepared = await prepareLegalQuery(reference, deps);
        if (!prepared.ok) return { count: 0, results: [], error: remoteLegalErrorMessage(prepared.reason) };
        // Une référence se cite sans nom : si la préparation a retiré quoi que ce soit, rien ne part.
        if (prepared.removedCount > 0) return { count: 0, results: [], error: remoteLegalErrorMessage("possible_name") };
        const res = await nav.resolve(prepared.query);
        if (!res.ok) return { count: 0, results: [], error: failureMessage(res) };
        seenBase(res.data.baseVersion);
        const results = res.data.matches.map((m) => ({
          id: m.id,
          citation: m.citation,
          confidence: m.confidence,
          ...(m.notice ? { notice: m.notice } : {}),
        }));
        remember(results.map((r) => r.id));
        return { count: results.length, results };
      }, { count: 0, results: [], error: UNAVAILABLE }),

    searchBatch: ({ queries, limit }) =>
      safely(async (): Promise<BatchSearchOutput> => {
        // Préparation de chaque terme, dans l'ordre ; un terme refusé garde sa place avec son motif.
        const slots: Array<{ query: string; prepared: PreparedQuery; removed: boolean } | { query: string; error: string }> = [];
        for (const query of queries) {
          if (hasCaseNumber(query)) {
            slots.push({ query, error: CASE_NUMBER_REFUSED });
            continue;
          }
          const p = await prepareLegalQuery(query, deps);
          if (!p.ok) slots.push({ query, error: remoteLegalErrorMessage(p.reason) });
          else if (p.removedCount > 0 && isMeaninglessQuery(p.query)) slots.push({ query, error: remoteLegalErrorMessage("name_only") });
          else slots.push({ query: p.query, prepared: p.query, removed: p.removedCount > 0 });
        }
        const toSend = slots.filter((s): s is { query: string; prepared: PreparedQuery; removed: boolean } => "prepared" in s);
        if (toSend.length === 0) return { results: slots.map((s) => ({ query: s.query, error: "error" in s ? s.error : UNAVAILABLE })) };
        const k = Math.min(Math.max(limit ?? 5, 1), 10);
        const res = await nav.searchBatch(toSend.map((s) => s.prepared), { k });
        let next = 0;
        return {
          results: slots.map((s): BatchSearchEntry => {
            if (!("prepared" in s)) return s;
            const item: SearchBatchItemV1 | undefined = res.ok ? res.data.results[next] : undefined;
            next += 1;
            if (!res.ok) return { query: s.query, error: failureMessage(res) };
            if (!item) return { query: s.query, error: UNAVAILABLE };
            if (!("response" in item)) return { query: s.query, error: itemErrorMessage(item) };
            seenBase(item.response.baseVersion);
            const results = item.response.hits.map(toLibraryResultWithIds);
            remember(results.flatMap((r) => (r.id ? [r.id] : [])));
            return { query: s.query, count: results.length, results, ...(s.removed ? { avertissement: removedForAgentNotice(s.query) } : {}) };
          }),
        };
      }, { results: queries.map((query) => ({ query, error: UNAVAILABLE })) }),

    readDocuments: ({ ids, full }) =>
      safely(async (): Promise<ReadDocumentsOutput> => {
        if (full === true && ids.length > READ_FULL_MAX) {
          return {
            documents: [],
            notFound: [],
            error: `Texte complet (full) : ${READ_FULL_MAX} identifiants au plus par lecture. Lis les autres sans full (extrait de 2 000 caractères) ou en plusieurs fois.`,
          };
        }
        const refs = ids.map((r): NavigationRef => ("id" in r ? { id: r.id.trim() } : r));
        if (refs.some((r) => "id" in r && !isClientDocumentId(r.id) && !served.has(r.id))) {
          return { documents: [], notFound: [], error: UNKNOWN_KEY };
        }
        // Forme hors contrat refusée ici, sans envoi : un `invalid_request` du serveur vient alors de lui seul.
        const schemes: readonly string[] = NAVIGATION_ID_SCHEMES;
        if (!refs.every((r) => "id" in r || schemes.includes(r.scheme)) || !GetRequestV1.safeParse({ jurisdiction: "FR", ids: refs }).success) {
          return { documents: [], notFound: [], error: readFailure({ error: "invalid_request" }) };
        }
        const hasKeys = refs.some((r) => "id" in r);
        if (legacyGet && hasKeys && nav.readDocument) {
          const out = await readLegacy(refs, full === true);
          remember(out.documents.map((d) => d.id));
          return out;
        }
        const res = await nav.getDocuments(refs, full === true ? { full: true } : undefined);
        let out: ReadDocumentsOutput;
        if (!res.ok && res.error === "invalid_request" && !res.limit && hasKeys && nav.readDocument) {
          out = await readLegacy(refs, full === true);
          // Retenu seulement si la lecture des seuls identifiants officiels passe : sinon le 400 vient d'eux, pas des clés.
          if (out.error === undefined) legacyGet = true;
        } else if (!res.ok) {
          return { documents: [], notFound: [], error: readFailure(res) };
        } else {
          seenBase(res.data.baseVersion);
          out = fromBatchGet(res.data);
        }
        remember(out.documents.map((d) => d.id));
        return out;
      }, { documents: [], notFound: [], error: UNAVAILABLE }),

    citations: ({ id, direction, limit }) =>
      safely(async (): Promise<CitationsOutput> => {
        // Clé servie sans forme stricte (`ja:`, `boi:`…) jamais rendue par le serveur : le dire, plutôt que « identifiant invalide ».
        const prefix = unreadableServerKeyPrefix(id, served);
        if (prefix !== null) return { direction, truncated: false, results: [], error: notReadableMessage(prefix) };
        const res = await nav.citations(id, { direction, ...(limit !== undefined ? { limit } : {}) });
        if (!res.ok) {
          return {
            direction,
            truncated: false,
            results: [],
            error:
              res.error === "invalid_request"
                ? "Identifiant d'article invalide : passe l'identifiant `id` renvoyé par la recherche ou par resoudre_reference."
                : failureMessage(res),
          };
        }
        remember(res.data.links.flatMap((l) => ("raw" in l.target ? [] : [l.target.id])));
        return {
          direction,
          truncated: res.data.truncated,
          results: res.data.links.map((l): CitationEntry =>
            "raw" in l.target
              ? { reference: l.target.raw, type: l.type, origin: l.origin }
              : { id: l.target.id, citation: l.target.citation, type: l.type, origin: l.origin },
          ),
        };
      }, { direction, truncated: false, results: [], error: UNAVAILABLE }),
  };
}

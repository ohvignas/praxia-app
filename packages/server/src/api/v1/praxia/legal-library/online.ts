/**
 * Écran de la bibliothèque en « serveur seul » (option A, décision du 20/11/2026) : pour la France, quand la
 * recherche en ligne est en service, la recherche et la lecture d'un document passent par le serveur juridique. Le
 * pack local n'est plus consulté. Le sommaire et les statistiques n'existent pas encore côté serveur : ces routes le
 * disent, elles ne lisent pas un pack local qui peut être périmé.
 *
 * Ce qui part vers le serveur : la question, pseudonymisée avant l'envoi (ou refusée), le nombre de résultats et,
 * s'ils sont posés, les deux filtres de date. Rien d'autre : ni affaire, ni client, ni utilisateur.
 */
import { DEFAULT_LIMITS } from "@praxia/legal-api-contract";
import type { LegalArticleRead } from "../agent/tool-deps";
import type { RemoteLegalSearchService, RemoteSearchFailure } from "../../../../legal-remote/remote-search";
import { hasRgNumber } from "../../../../legal-remote/case-numbers";
import { limitScreenMessage } from "../../../../legal-remote/server-limits";
import { isClientDocumentId } from "../../../../legal-remote/read-document";
import { praxiaError, type PraxiaOutcome } from "../context";

/** Filtres de l'écran. Seules les dates se traduisent côté serveur. */
export interface LibraryScreenFilters {
  sourceKinds?: readonly string[];
  codeTitle?: string;
  fromDate?: string;
  toDate?: string;
}

export interface OnlineLibraryHit {
  id: string;
  documentId: string;
  title: string;
  sourceId: string;
  jurisdictionId: string;
  citation: string;
  url: string;
  text: string;
  score: number;
  /** Référence exacte reconnue par le serveur (trouvée par sa citation seule, sans recherche plein texte). */
  exactReference?: true;
  /** Mention de période du serveur (version qui n'est pas en vigueur à la date demandée), hors de l'extrait. */
  notice?: string;
}

const ONLINE_SOURCE_ID = "praxia-legal-api";
/** L'écran demande jusqu'à 30 résultats ; le contrat du serveur en rend au plus `kMax` (20) : la demande est plafonnée. */
const SCREEN_MAX_RESULTS = DEFAULT_LIMITS.kMax;


const PLAN_FREE_MESSAGE = "Votre compte est en offre gratuite : la bibliothèque juridique demande un abonnement.";

/** Type de l'erreur rendue à l'écran : l'offre gratuite a le sien, pour que l'écran propose l'abonnement. */
function typeOf(error: RemoteSearchFailure): "legal_library_plan_free" | "legal_library_online_unavailable" {
  return error === "plan_free" ? "legal_library_plan_free" : "legal_library_online_unavailable";
}

/** Message pour l'avocat, à l'écran (jamais de détail technique). */
export function onlineLibraryMessage(error: RemoteSearchFailure): string {
  switch (error) {
    case "disabled":
      return "La recherche juridique en ligne n'est pas active sur ce poste : elle demande une licence Praxia active.";
    case "unauthorized":
      return "La bibliothèque juridique en ligne a refusé l'accès : vérifiez la licence de ce poste dans votre compte Praxia.";
    case "plan_free":
      return PLAN_FREE_MESSAGE;
    case "rate_limited":
      return "Trop de recherches en peu de temps : réessayez dans une minute.";
    case "busy":
      return "La bibliothèque juridique en ligne est occupée : réessayez dans quelques instants.";
    case "name_only":
      return "Cette recherche n'a pas été envoyée : une fois le nom propre retiré, il ne reste aucun terme à chercher. La recherche par nom (arrêt, loi, partie) n'est pas encore possible dans la bibliothèque en ligne ; cherchez par notion juridique ou par numéro d'article.";
    case "empty_after_redaction":
    case "residual_pii":
    case "possible_name":
    case "blocked_by_firewall":
      return "Cette recherche n'a pas été envoyée : elle contient un nom ou une donnée personnelle. Reformulez-la en termes juridiques, sans nom ni coordonnée.";
    case "detector_unavailable":
    case "detector_downloading":
      return "Cette recherche n'a pas été envoyée : le détecteur de données personnelles de ce Mac n'est pas prêt. Réessayez dans quelques minutes.";
    case "invalid_request":
      return "Cette recherche n'est pas acceptée par la bibliothèque en ligne : raccourcissez-la ou reformulez-la.";
    case "timeout":
      return "La bibliothèque juridique en ligne n'a pas répondu à temps : la recherche n'a pas été effectuée. Réessayez dans quelques instants.";
    default:
      return "La bibliothèque juridique en ligne est injoignable pour le moment. Vérifiez votre connexion et réessayez.";
  }
}

const RG_NUMBER_REFUSED =
  "Cette recherche n'a pas été envoyée : elle contient un numéro de répertoire général (RG), qui identifie l'affaire d'un client et aucune décision publiée. Cherchez la décision par juridiction et date (ex. « CA Paris, 12 mars 2019 »), par numéro de pourvoi, ou par notion juridique.";

function statusOf(error: RemoteSearchFailure): 400 | 403 | 503 {
  if (error === "disabled" || error === "unauthorized" || error === "plan_free") return 403;
  if (error === "empty_after_redaction" || error === "residual_pii" || error === "possible_name" || error === "name_only" || error === "blocked_by_firewall" || error === "invalid_request") return 400;
  return 503;
}

/**
 * Délai d'attente pour l'écran (« 30 secondes », « 2 minutes », « une heure ») : même règle que `delaiEnClair` du
 * renderer, qui affiche ce message tel quel.
 */
export function delaiEnClair(seconds: number): string {
  if (seconds >= 3600) {
    const heures = Math.ceil(seconds / 3600);
    return heures === 1 ? "une heure" : `${heures} heures`;
  }
  if (seconds >= 60) {
    const minutes = Math.ceil(seconds / 60);
    return minutes === 1 ? "une minute" : `${minutes} minutes`;
  }
  return seconds <= 1 ? "1 seconde" : `${seconds} secondes`;
}

/**
 * Quota du serveur juridique atteint (recherche ou lecture) : 429, avec le délai annoncé dans le message et dans
 * `Retry-After` ; sans délai annoncé, aucun chiffre inventé.
 */
function rateLimited(retryAfterSec: number | undefined): PraxiaOutcome<never> {
  const attente = retryAfterSec !== undefined ? `dans ${delaiEnClair(retryAfterSec)}` : "dans un instant";
  return {
    ok: false,
    status: 429,
    body: { error: { message: `Trop de demandes en peu de temps : réessayez ${attente}.`, type: "rate_limited" } },
    ...(retryAfterSec !== undefined ? { headers: { "Retry-After": String(retryAfterSec) } } : {}),
  };
}

export async function searchLegalLibraryOnline(input: {
  remote: RemoteLegalSearchService;
  jurisdictionId: string;
  query: string;
  limit?: number;
  filters?: LibraryScreenFilters;
}): Promise<PraxiaOutcome<{ data: OnlineLibraryHit[]; notice?: string }>> {
  // Un filtre que le serveur ne sait pas appliquer n'est jamais ignoré en silence : la recherche est refusée.
  const untranslated = [
    ...((input.filters?.sourceKinds?.length ?? 0) > 0 ? ["type de source"] : []),
    ...(input.filters?.codeTitle ? ["titre du code"] : []),
  ];
  if (untranslated.length > 0) {
    return praxiaError(400, "filter_not_available_online", `Filtre indisponible en ligne : ${untranslated.join(", ")}. Retirez-le pour lancer la recherche.`);
  }
  // Un RG identifie l'affaire d'un client, jamais une décision publiée : refusé avant tout envoi, quel que soit le reste
  // de la phrase (et non plus « par hasard » quand « RG » en tête de phrase passait pour un nom).
  if (hasRgNumber(input.query)) return praxiaError(400, "case_number_not_sent", RG_NUMBER_REFUSED);
  const res = await input.remote.searchRaw({
    query: input.query,
    limit: input.limit ?? 20,
    maxLimit: SCREEN_MAX_RESULTS,
    filters: {
      ...(input.filters?.fromDate ? { from: input.filters.fromDate } : {}),
      ...(input.filters?.toDate ? { to: input.filters.toDate } : {}),
    },
  });
  if (!res.ok) {
    if (res.error === "rate_limited") return rateLimited(res.retryAfterSec);
    // Borne du serveur nommée (k, longueur…) : la dire à l'avocat, plutôt que « reformulez-la ».
    const message = res.limit ? limitScreenMessage(res.limit) : onlineLibraryMessage(res.error);
    return praxiaError(statusOf(res.error), typeOf(res.error), message);
  }
  return {
    ok: true,
    status: 200,
    body: {
      // Un nom a été retiré avant l'envoi : l'avocat doit le savoir, sinon il lit des résultats pour une autre
      // question que la sienne (« arrêt Blanco » devient « arrêt »).
      ...(res.removedCount > 0 ? { notice: removedNotice(res.sentQuery) } : {}),
      // Un résultat sans identifiant ne pourrait pas être ouvert : il n'est pas rendu.
      data: res.results
        .map((r, index) => ({ r, index, detail: res.details?.[index] }))
        .filter((x): x is typeof x & { r: { id: string } } => typeof x.r.id === "string" && x.r.id !== "")
        .map(({ r, index, detail }) => ({
          id: r.id,
          documentId: r.id,
          title: r.title,
          sourceId: ONLINE_SOURCE_ID,
          jurisdictionId: input.jurisdictionId,
          citation: r.citation,
          url: r.url ?? "",
          // Extrait sans la mention de période (affichée à part) quand le serveur la donne séparément.
          text: detail ? detail.snippet : r.snippet,
          // Le serveur rend les résultats classés, sans score : l'ordre est gardé par un score décroissant.
          score: res.results.length - index,
          ...(detail && detail.matchedBy.length === 1 && detail.matchedBy[0] === "citation" ? { exactReference: true as const } : {}),
          ...(detail?.notice ? { notice: detail.notice } : {}),
        })),
    },
  };
}

/** Message affiché quand un nom ou une donnée personnelle a été retiré de la question avant l'envoi. */
export function removedNotice(sentQuery: string): string {
  return `Un nom propre ou une donnée personnelle a été retiré de votre recherche avant l'envoi. La recherche a porté sur : « ${sentQuery} ». La recherche par nom (arrêt, loi, partie) n'est pas encore possible dans la bibliothèque en ligne.`;
}

export interface OnlineLibraryDocument {
  id: string;
  jurisdiction_id: string;
  source_id: string;
  /** Inconnu en ligne : le serveur ne rend pas cette classification. */
  source_kind: null;
  title: string;
  citation: string;
  url: string;
  effective_date: string | null;
  updated_at: string;
  code_title: null;
  article_number: string | null;
  decision_number: null;
  parent_path: string[];
  text: string;
  /** Le texte dépasse la taille servie en une fois. */
  truncated: boolean;
  notice: string | null;
}

const DOCUMENT_NOT_AVAILABLE = "Ce document n'est pas disponible dans la bibliothèque juridique en ligne pour le moment.";

/**
 * Échec de lecture d'un document : « introuvable » (404) ne se confond jamais avec une panne (503) ni avec un quota
 * atteint (429, délai `Retry-After` transmis à l'écran quand le serveur juridique l'annonce).
 */
function documentReadFailure(res: Extract<LegalArticleRead, { found: false }>): PraxiaOutcome<never> {
  const failure = res.failure as RemoteSearchFailure | "not_found" | undefined;
  // Sans motif (identifiant que l'app ne sait pas lire), introuvable ou identifiant refusé avant l'envoi : réessayer
  // n'y changerait rien.
  if (failure === undefined || failure === "not_found" || failure === "invalid_request") {
    return praxiaError(404, "not_found", DOCUMENT_NOT_AVAILABLE);
  }
  if (failure === "rate_limited") return rateLimited(res.retryAfterSec);
  return praxiaError(statusOf(failure), typeOf(failure), onlineLibraryMessage(failure));
}

export async function readLegalLibraryDocumentOnline(input: {
  remote: RemoteLegalSearchService;
  jurisdictionId: string;
  documentId: string;
}): Promise<PraxiaOutcome<{ document: OnlineLibraryDocument }>> {
  const res: LegalArticleRead = await input.remote.readArticle({ id: input.documentId });
  if (!res.found) return documentReadFailure(res);
  return {
    ok: true,
    status: 200,
    body: {
      document: {
        id: res.id,
        jurisdiction_id: input.jurisdictionId,
        source_id: ONLINE_SOURCE_ID,
        source_kind: null,
        title: res.title,
        citation: res.citation,
        url: res.url,
        // Jamais de date d'entrée en vigueur en ligne : le lecteur afficherait « En vigueur » pour une version
        // qui peut être ancienne ou abrogée. L'état du texte vient du serveur, dans `notice`.
        effective_date: null,
        updated_at: res.versionDate ?? "",
        code_title: null,
        article_number: res.articleNumber ?? null,
        decision_number: null,
        parent_path: [],
        // Le lecteur n'affiche que `text` : l'avertissement du serveur (version, abrogation) et la troncature y
        // sont inscrits, pour qu'un texte partiel ou hors vigueur ne se lise jamais comme complet et en vigueur.
        text: [res.notice ? `[${res.notice}]` : null, res.text, res.truncated ? "[Texte tronqué : la suite n'est pas affichée ici. Consultez la source officielle.]" : null]
          .filter((part): part is string => part !== null)
          .join("\n\n"),
        truncated: res.truncated,
        notice: res.notice ?? null,
      },
    },
  };
}

/** Œuvres de décisions (constitutionnelles, judiciaires, administratives) : préfixes des clés des bases serveur. */
// Clés d'œuvre des décisions : ECLI, `dec:<juridiction>:<numéro>:<date>` (sans ECLI), ou clé de version reprise
// (`judilibre…:`, `jade:`, `constit:`, `juri:`…) quand ni l'un ni l'autre n'existe.
const DECISION_WORK_PREFIXES = ["ecli:", "dec:", "judilibre", "jade:", "constit:", "lf-constit:", "juri:", "capp:", "inca:", "cass:"];

export interface CitingDecision {
  id: string;
  citation: string;
}

/**
 * Bouton « Décisions qui citent cet article » affiché seulement si le serveur annonce la capacité (index des citations
 * entrantes ET visas de décisions) : sans eux, il répondrait toujours « pas encore disponible » ou « aucune décision ».
 * Lecture impossible ⇒ `false` (masqué). Rien du dossier ne part : `GET /health`, sans jeton.
 */
export async function citingDecisionsCapabilityOnline(input: {
  remote: RemoteLegalSearchService;
}): Promise<PraxiaOutcome<{ data: { citingDecisions: boolean } }>> {
  const citingDecisions = input.remote.citingDecisionsAvailable ? await input.remote.citingDecisionsAvailable().catch(() => false) : false;
  return { ok: true, status: 200, body: { data: { citingDecisions } } };
}

/**
 * « Décisions qui citent cet article » : citations entrantes du serveur, décisions seulement. Seul l'identifiant public
 * du document part. Un serveur plus ancien (route inconnue) ou une base sans index le dit, sans résultat faux.
 */
export async function citingDecisionsOnline(input: {
  remote: RemoteLegalSearchService;
  documentId: string;
}): Promise<PraxiaOutcome<{ data: CitingDecision[]; truncated: boolean }>> {
  const notYet = () =>
    praxiaError(503, "citations_not_available_yet", "La liste des décisions qui citent cet article n'est pas encore disponible sur la bibliothèque juridique en ligne.");
  if (!input.remote.citations) return notYet();
  const res = await input.remote.citations(input.documentId, { direction: "in", limit: 50 });
  if (!res.ok) {
    if (res.error === "unsupported" || res.error === "not_ready") return notYet();
    if (res.error === "not_found") return praxiaError(404, "not_found", "Ce document n'est pas disponible dans la bibliothèque juridique en ligne pour le moment.");
    if (res.error === "invalid_request") return praxiaError(400, "invalid_request", "Ce document ne peut pas être consulté en ligne.");
    return praxiaError(statusOf(res.error), typeOf(res.error), onlineLibraryMessage(res.error));
  }
  const seen = new Set<string>();
  const data: CitingDecision[] = [];
  for (const l of res.data.links) {
    if ("raw" in l.target || !DECISION_WORK_PREFIXES.some((p) => "workId" in l.target && l.target.workId.startsWith(p))) continue;
    // Seules les décisions que le lecteur peut ouvrir : forme officielle stricte, ou clé rendue par le serveur (ces
    // citations comprises : le client les retient à la réception).
    if (!(input.remote.isReadable ?? isClientDocumentId)(l.target.id)) continue;
    // Une décision peut citer l'article par plusieurs liens (visa, application) : une seule ligne.
    if (seen.has(l.target.id)) continue;
    seen.add(l.target.id);
    data.push({ id: l.target.id, citation: l.target.citation });
  }
  return { ok: true, status: 200, body: { data, truncated: res.data.truncated } };
}

/** Sommaire et statistiques : pas encore servis en ligne. Réponse explicite, jamais le pack local. */
export function notAvailableOnline(what: "sommaire" | "statistiques"): PraxiaOutcome<never> {
  return praxiaError(
    404,
    "not_available_online",
    what === "sommaire"
      ? "La navigation par sommaire sera bientôt disponible en ligne. Utilisez la recherche pour trouver un texte."
      : "Les statistiques de la bibliothèque en ligne ne sont pas encore disponibles.",
  );
}

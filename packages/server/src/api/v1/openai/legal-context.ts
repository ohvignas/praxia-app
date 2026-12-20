import { JurisdictionIdSchema, type JurisdictionId, type LegalSearchHit } from "@praxia/legal-knowledge";

import { buildCaseLegalQuery } from "./case-legal-query.js";
import type { HandlerContext } from "./handler-context.js";
import type { LegalSearchMiss, PraxiaSource } from "./system-persona.js";
import { localPackAllowed } from "../praxia/agent/legal-search-mode.js";

/**
 * « Serveur seul » (décision du 19/11/2026) : pour la France, quand la recherche en ligne est en service, ce chat ne
 * lit PAS le pack local, même installé (il peut être périmé). Il n'envoie jamais la question de l'avocat au serveur :
 * elle partirait telle quelle. Hors générations « dossier entier » (`retrieveCaseLegalSourcesOnline`, requête
 * fabriquée sur le poste), il travaille donc sans source de droit, et le dit.
 */
export function legalLibraryNotConsulted(ctx: HandlerContext, jurisdictionId: string | null | undefined): boolean {
  return typeof jurisdictionId === "string" && !localPackAllowed(jurisdictionId, ctx.remoteLegalSearch);
}

export async function maybeBuildCaseLegalContext(input: {
  caseFile: unknown;
  userMessage: string;
  ctx: HandlerContext;
}): Promise<string> {
  if (!input.ctx.legalKnowledge || input.userMessage.trim().length === 0) return "";

  const jurisdictionId = caseJurisdictionId(input.caseFile);
  if (jurisdictionId === null || legalLibraryNotConsulted(input.ctx, jurisdictionId)) return "";

  if (input.ctx.legalKnowledge.buildToolContext !== undefined) {
    return input.ctx.legalKnowledge.buildToolContext({
      jurisdictionId,
      query: input.userMessage,
      limit: 5,
    });
  }

  return "";
}

/** Nombre d'extraits demandés au serveur pour une génération. */
export const CASE_LEGAL_SOURCES_LIMIT = 5;
/** Articles de code lus en entier (les premiers du classement) ; les autres résultats gardent leur extrait. */
export const CASE_LEGAL_FULL_TEXTS = 3;
/** Borne d'un texte lu en entier, pour le budget de jetons de la génération. */
export const CASE_LEGAL_FULL_TEXT_CHARS = 3000;

export type CaseLegalSearch = { found: true; sources: Array<Omit<PraxiaSource, "n">> } | { found: false; miss: LegalSearchMiss };

type OnlineFailure = Extract<Awaited<ReturnType<NonNullable<HandlerContext["remoteLegalSearch"]>["searchRaw"]>>, { ok: false }>["error"];

/** Ce que l'avocat doit savoir d'un échec, sans détail technique : offre gratuite, contrôle local pas prêt, service injoignable. */
function missFor(error: OnlineFailure): LegalSearchMiss {
  switch (error) {
    case "plan_free":
      return "plan_free";
    case "detector_downloading":
      return "detector";
    case "detector_unavailable":
      return "detector_down";
    case "unreachable":
    case "timeout":
    case "not_ready":
    case "rate_limited":
    case "busy":
    case "invalid_response":
      return "unreachable";
    default:
      return "unavailable";
  }
}

function isCodeArticle(url: string | undefined): boolean {
  return url !== undefined && url.startsWith("https://www.legifrance.gouv.fr/codes/");
}

/**
 * Générations « dossier entier » d'une affaire française : textes tirés du serveur juridique. La requête est fabriquée
 * sur le poste (`buildCaseLegalQuery`, vocabulaire fermé) ; la consigne de génération n'entre pas ici. Les premiers
 * articles de code sont lus en entier (`GET /v1/document/:id` : seul l'identifiant rendu par le serveur part), l'un
 * après l'autre. Ne lève jamais : chaque échec devient un motif simple, dit à l'avocat.
 */
export async function retrieveCaseLegalSourcesOnline(input: {
  caseFile: unknown;
  /** Texte des pièces lues, lu ici seulement pour choisir des notions du lexique. */
  pieces: readonly string[];
  remote: NonNullable<HandlerContext["remoteLegalSearch"]>;
}): Promise<CaseLegalSearch> {
  const raw = input.caseFile !== null && typeof input.caseFile === "object" ? (input.caseFile as { matter?: unknown }).matter : undefined;
  const query = buildCaseLegalQuery({ matter: typeof raw === "string" ? raw : "", texts: input.pieces });
  if (query === null) return { found: false, miss: "unavailable" };
  // Lecture d'état locale (licence, jeton) : son échec n'est pas une panne du service en ligne.
  if (!(await input.remote.available().catch(() => false))) return { found: false, miss: "unavailable" };
  try {
    const res = await input.remote.searchRaw({ query, limit: CASE_LEGAL_SOURCES_LIMIT, refuseIfRedacted: true });
    if (!res.ok) return { found: false, miss: missFor(res.error) };
    if (res.results.length === 0) return { found: false, miss: "no_result" };
    const sources: Array<Omit<PraxiaSource, "n">> = [];
    let fullTexts = 0;
    let readFailed = false;
    for (const r of res.results) {
      let snippet = r.snippet;
      if (!readFailed && fullTexts < CASE_LEGAL_FULL_TEXTS && r.id !== undefined && isCodeArticle(r.url)) {
        fullTexts += 1;
        // Une lecture à la fois ; un échec garde l'extrait et arrête les lectures suivantes (pas trois attentes).
        const read = await input.remote.readArticle({ id: r.id }).catch(() => null);
        if (read?.found === true && read.text.trim().length > 0) {
          const text =
            read.text.length > CASE_LEGAL_FULL_TEXT_CHARS
              ? `${read.text.slice(0, CASE_LEGAL_FULL_TEXT_CHARS).trimEnd()}\n(texte tronqué)`
              : read.text;
          // La mention d'état (« abrogé le … ») suit le texte, comme elle suit l'extrait.
          snippet = read.notice ? `${text} — ${read.notice}` : text;
        } else {
          readFailed = true;
        }
      }
      sources.push({
        type: "legal",
        label: r.title && r.title !== r.citation ? `${r.citation} — ${r.title}` : r.citation,
        ...(r.url ? { url: r.url } : {}),
        snippet,
        score: 1,
      });
    }
    return { found: true, sources };
  } catch {
    return { found: false, miss: "unreachable" };
  }
}

/** Variante structurée : renvoie les hits juridiques bruts (pour sources citables). */
export async function maybeRetrieveCaseLegalSources(input: {
  caseFile: unknown;
  userMessage: string;
  ctx: HandlerContext;
  limit?: number;
}): Promise<LegalSearchHit[]> {
  if (!input.ctx.legalKnowledge?.search || input.userMessage.trim().length === 0) return [];
  const jurisdictionId = caseJurisdictionId(input.caseFile);
  if (jurisdictionId === null || legalLibraryNotConsulted(input.ctx, jurisdictionId)) return [];
  return input.ctx.legalKnowledge.search({ jurisdictionId, query: input.userMessage, limit: input.limit ?? 5 });
}

/**
 * Chat « bibliothèque juridique » (aucun dossier) : interroge directement le pack
 * d'une juridiction explicite. Même moteur que le path dossier, sans dépendre d'un
 * `caseFile`. Renvoie [] si le pack n'est pas branché ou la question vide.
 */
export async function retrieveLegalSourcesForJurisdiction(input: {
  jurisdictionId: JurisdictionId;
  userMessage: string;
  ctx: HandlerContext;
  limit?: number;
}): Promise<LegalSearchHit[]> {
  if (!input.ctx.legalKnowledge?.search || input.userMessage.trim().length === 0) return [];
  if (legalLibraryNotConsulted(input.ctx, input.jurisdictionId)) return [];
  return input.ctx.legalKnowledge.search({
    jurisdictionId: input.jurisdictionId,
    query: input.userMessage,
    limit: input.limit ?? 5,
  });
}

export function caseJurisdictionId(caseFile: unknown): JurisdictionId | null {
  if (caseFile === null || typeof caseFile !== "object") return null;
  const raw = (caseFile as { jurisdiction_id?: unknown }).jurisdiction_id;
  const parsed = JurisdictionIdSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

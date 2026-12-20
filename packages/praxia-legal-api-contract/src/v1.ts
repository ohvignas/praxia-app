import { z } from "zod";
import {
  DocTypeSchema,
  EdgeTypeSchema,
  IdentSchemeSchema,
  IsoDate,
  ServerSearchFiltersSchema,
  VersionStateSchema,
} from "./legal-enums.js";
import { OfficialIdentRef, WorkOrVersionKey } from "./official-ids.js";

/**
 * Plafonds par défaut du contrat v1. Les réglages d'un déploiement peuvent
 * les abaisser (cf. `LegalApiLimitsSchema`), jamais les dépasser.
 */
export const DEFAULT_LIMITS = {
  bodyBytes: 8192,
  queryChars: 500,
  kMax: 20,
  linksMax: 50,
  getIdsMax: 20,
  responseBytes: 262_144,
  fullTextBytes: 2_097_152,
  ratePerMinute: 30,
  ratePerDay: 1000,
  serverTimeoutMs: 10_000,
  /** `POST /v1/search:batch` : somme maximale des `k` des requêtes d'un lot (au-delà, lot refusé en entier). */
  searchBatchKSum: 100,
} as const;

/** Alias historique (nom du plan). */
export const LIMITS = DEFAULT_LIMITS;

const limit = (max: number) => z.number().int().positive().max(max).default(max);

/** Paramètres réglables du service : chaque valeur peut être abaissée, jamais relevée au-dessus du défaut. */
export const LegalApiLimitsSchema = z
  .object({
    bodyBytes: limit(DEFAULT_LIMITS.bodyBytes),
    queryChars: limit(DEFAULT_LIMITS.queryChars),
    kMax: limit(DEFAULT_LIMITS.kMax),
    linksMax: limit(DEFAULT_LIMITS.linksMax),
    getIdsMax: limit(DEFAULT_LIMITS.getIdsMax),
    responseBytes: limit(DEFAULT_LIMITS.responseBytes),
    fullTextBytes: limit(DEFAULT_LIMITS.fullTextBytes),
    ratePerMinute: limit(DEFAULT_LIMITS.ratePerMinute),
    ratePerDay: limit(DEFAULT_LIMITS.ratePerDay),
    serverTimeoutMs: limit(DEFAULT_LIMITS.serverTimeoutMs),
    searchBatchKSum: limit(DEFAULT_LIMITS.searchBatchKSum),
  })
  .strict();
export type LegalApiLimits = z.infer<typeof LegalApiLimitsSchema>;

/** Entier strict depuis une chaîne d'environnement (chiffres seuls) ; sinon refus, jamais NaN. */
const elimit = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && /^\d{1,15}$/.test(v) ? Number(v) : v), limit(max));

/** Variante « variables d'environnement » de `LegalApiLimitsSchema` (mêmes plafonds, valeurs en chaînes). */
export const LegalApiLimitsEnvSchema = z
  .object({
    bodyBytes: elimit(DEFAULT_LIMITS.bodyBytes),
    queryChars: elimit(DEFAULT_LIMITS.queryChars),
    kMax: elimit(DEFAULT_LIMITS.kMax),
    linksMax: elimit(DEFAULT_LIMITS.linksMax),
    getIdsMax: elimit(DEFAULT_LIMITS.getIdsMax),
    responseBytes: elimit(DEFAULT_LIMITS.responseBytes),
    fullTextBytes: elimit(DEFAULT_LIMITS.fullTextBytes),
    ratePerMinute: elimit(DEFAULT_LIMITS.ratePerMinute),
    ratePerDay: elimit(DEFAULT_LIMITS.ratePerDay),
    serverTimeoutMs: elimit(DEFAULT_LIMITS.serverTimeoutMs),
    searchBatchKSum: elimit(DEFAULT_LIMITS.searchBatchKSum),
  })
  .strict();

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Adresse du service : origine https seule (http uniquement en boucle locale), indépendante de l'hébergeur. */
export const LegalApiEndpointConfigSchema = z
  .object({
    baseUrl: z
      .string()
      .url()
      .refine((value) => {
        try {
          const u = new URL(value);
          if (u.username !== "" || u.password !== "") return false;
          if (u.pathname !== "/" || u.search !== "" || u.hash !== "") return false;
          return u.protocol === "https:" || (u.protocol === "http:" && LOOPBACK_HOSTS.has(u.hostname));
        } catch {
          return false;
        }
      }),
  })
  .strict();
export type LegalApiEndpointConfig = z.infer<typeof LegalApiEndpointConfigSchema>;

const Jurisdiction = z.literal("FR");
const IdentRef = z.object({ scheme: IdentSchemeSchema, value: z.string().max(200) }).strict();
/** Lien vers la source officielle : `https:` seulement (jamais `javascript:`, `file:`, `data:` ni `http:`). */
const HttpsUrl = z
  .string()
  .max(2048)
  .url()
  .refine((u) => {
    try {
      return new URL(u).protocol === "https:";
    } catch {
      return false;
    }
  });
/** Identifiant officiel renvoyé par le serveur (aller d'un résultat de recherche à `get`). */
const OfficialIdRef = z.object({ scheme: IdentSchemeSchema, value: z.string().max(200) }).strict();

/**
 * Élément d'une lecture groupée : identifiant officiel, ou clé d'œuvre ou de version rendue par le serveur (décision TA ou
 * CAA sans identifiant officiel non ambigu : le numéro de requête n'est unique que dans son tribunal).
 */
export const GetIdRefV1 = z.union([OfficialIdentRef, z.object({ id: WorkOrVersionKey }).strict()]);
export type GetIdRefV1 = z.infer<typeof GetIdRefV1>;

/** Schémas de requête dont les bornes dépendent des limites configurées. */
export function buildV1Schemas(input: z.input<typeof LegalApiLimitsSchema>) {
  // Revérifie le plafond : une valeur au-dessus du défaut lève une erreur.
  const limits = LegalApiLimitsSchema.parse(input);
  const SearchRequestV1 = z
    .object({
      jurisdiction: Jurisdiction,
      query: z.string().min(1).max(limits.queryChars).refine((q) => q.trim().length > 0),
      k: z.number().int().min(1).max(limits.kMax).default(Math.min(8, limits.kMax)),
      filters: ServerSearchFiltersSchema.optional(),
      detail: z.enum(["d0", "d1", "d2"]).default("d1"),
      /**
       * TA/CAA (serveur réglé « à la demande ») : "include" les interroge toujours (« Élargir aux TA et CAA ») ; "auto" laisse
       * le serveur décider. Présent : la réponse porte le champ `taCaa`. Absent : en-tête `x-praxia-ta-caa` seulement.
       */
      taCaa: z.enum(["auto", "include"]).optional(),
    })
    .strict();
  const GetRequestV1 = z
    .object({
      jurisdiction: Jurisdiction,
      ids: z.array(GetIdRefV1).min(1).max(limits.getIdsMax),
      refDate: IsoDate.optional(),
      zone: z.enum(["all", "motifs", "dispositif", "sommaire"]).default("all"),
      full: z.boolean().default(false),
    })
    .strict();
  const LinksRequestV1 = z
    .object({
      jurisdiction: Jurisdiction,
      id: WorkOrVersionKey,
      types: z.array(EdgeTypeSchema).optional(),
      limit: z.number().int().min(1).max(limits.linksMax).default(Math.min(20, limits.linksMax)),
    })
    .strict();
  /** `POST /v1/resolve` : références du texte résolues dans le catalogue, sans recherche plein texte. */
  const ResolveRequestV1 = z
    .object({
      jurisdiction: Jurisdiction,
      text: z.string().min(1).max(limits.queryChars).refine((q) => q.trim().length > 0),
      refDate: IsoDate.optional(),
    })
    .strict();
  /**
   * `GET /v1/document/<id>/citations` (paramètres de la chaîne de requête) : ce que le document cite (`out`) ou les
   * documents qui le citent (`in`).
   */
  const CitationsRequestV1 = z
    .object({
      direction: z.enum(["in", "out"]).default("out"),
      types: z.array(EdgeTypeSchema).min(1).optional(),
      limit: z.number().int().min(1).max(limits.linksMax).default(Math.min(20, limits.linksMax)),
      refDate: IsoDate.optional(),
    })
    .strict();
  return { SearchRequestV1, GetRequestV1, LinksRequestV1, ResolveRequestV1, CitationsRequestV1 };
}

const defaults = buildV1Schemas(LegalApiLimitsSchema.parse({}));
export const SearchRequestV1 = defaults.SearchRequestV1;
export const GetRequestV1 = defaults.GetRequestV1;
export const LinksRequestV1 = defaults.LinksRequestV1;
export const ResolveRequestV1 = defaults.ResolveRequestV1;
export const CitationsRequestV1 = defaults.CitationsRequestV1;
export type CitationsRequestV1 = z.infer<typeof CitationsRequestV1>;
/** `GET /v1/toc` : sommaire d'un code (alias « code du travail » ou identifiant LEGITEXT…). */
export const TocRequestV1 = z
  .object({
    code: z.string().min(1).max(200).refine((c) => c.trim().length > 0),
    depth: z.number().int().min(1).max(5).default(2),
    refDate: IsoDate.optional(),
  })
  .strict();
export type TocRequestV1 = z.infer<typeof TocRequestV1>;
/** `GET /v1/document/<id>/neighbors`. */
export const NeighborsRequestV1 = z.object({ refDate: IsoDate.optional() }).strict();
export type NeighborsRequestV1 = z.infer<typeof NeighborsRequestV1>;
export type ResolveRequestV1 = z.infer<typeof ResolveRequestV1>;
export type SearchRequestV1 = z.infer<typeof SearchRequestV1>;
export type GetRequestV1 = z.infer<typeof GetRequestV1>;
export type LinksRequestV1 = z.infer<typeof LinksRequestV1>;

/**
 * Niveau de publication d'une décision, lisible tel quel (« FP-B+R », « Publié au recueil Lebon »). Absent quand il est
 * inconnu. Émis seulement au client qui envoie `x-praxia-fields: publication` : les apps installées valident en strict.
 */
export const PublicationLevelV1 = z.string().min(1).max(100);

export const SearchHitV1 = z
  .object({
    id: z.string(),
    workId: z.string(),
    citation: z.string(),
    title: z.string(),
    snippet: z.string().max(300),
    url: HttpsUrl,
    articleNumber: z.string().nullable(),
    state: VersionStateSchema,
    // Mention lisible par l'avocat (état, période, « cassé par <citation> ») ; jamais une clé interne ; sinon null.
    notice: z.string().nullable(),
    matchedBy: z.array(z.enum(["citation", "bm25", "vector"])),
    officialIds: z.array(OfficialIdRef).max(20),
    publication: PublicationLevelV1.optional(),
  })
  .strict();
export type SearchHitV1 = z.infer<typeof SearchHitV1>;

export const SearchResponseV1 = z
  .object({
    baseVersion: z.string(),
    semantic: z.enum(["used", "skipped-model-mismatch", "skipped-no-vector", "partial", "fts-only"]),
    hits: z.array(SearchHitV1),
    /**
     * TA/CAA interrogés ou non, et pourquoi (`always` : réglage désactivé). Envoyé seulement si la requête porte `taCaa` :
     * les apps installées valident la réponse en strict et refuseraient un champ inconnu.
     */
    taCaa: z
      .object({ queried: z.boolean(), reason: z.enum(["always", "requested", "filter", "query", "skipped"]) })
      .strict()
      .optional(),
  })
  .strict();
export type SearchResponseV1 = z.infer<typeof SearchResponseV1>;

export const DocumentV1 = z
  .object({
    id: z.string(),
    workId: z.string(),
    citation: z.string(),
    title: z.string(),
    url: HttpsUrl,
    articleNumber: z.string().nullable(),
    state: VersionStateSchema,
    notice: z.string().nullable(),
    docType: DocTypeSchema,
    validFrom: IsoDate.nullable(),
    validTo: IsoDate.nullable(),
    officialIds: z.array(IdentRef),
    zone: z.enum(["all", "motifs", "dispositif", "sommaire"]),
    text: z.string(),
    truncated: z.boolean(),
    publication: PublicationLevelV1.optional(),
  })
  .strict();
export type DocumentV1 = z.infer<typeof DocumentV1>;

export const GetResponseV1 = z
  .object({
    baseVersion: z.string(),
    documents: z.array(DocumentV1),
    notFound: z.array(z.string().max(200)),
    // Identifiants de `notFound` qui désignent plusieurs œuvres (jamais l'une d'elles au hasard), avec leur nombre.
    // Émis seulement au client qui envoie `x-praxia-get-reasons: ambiguous` : les apps installées valident en strict.
    ambiguous: z.array(z.object({ scheme: IdentSchemeSchema, value: z.string().max(200), candidates: z.number().int().min(2) }).strict()).optional(),
  })
  .strict();
export type GetResponseV1 = z.infer<typeof GetResponseV1>;

/**
 * Réponse de `POST /v1/resolve`. `exact` : une seule version possible ; `ambiguous` : le nom du code désigne plusieurs
 * textes qui portent tous l'article cité (une entrée par texte). Rien de résolu : `matches` vide. `id` se lit avec
 * `GET /v1/document/:id`. `notice` : version qui n'est pas en vigueur à `refDate` (la plus proche est rendue).
 */
export const ResolveResponseV1 = z
  .object({
    baseVersion: z.string(),
    matches: z.array(
      z
        .object({
          id: z.string().max(200),
          citation: z.string(),
          confidence: z.enum(["exact", "ambiguous"]),
          // Mention lisible : version hors de sa période à `refDate` (antérieure, à venir, plus en vigueur), état ou
          // « cassé par <citation> » ; jamais une clé interne ; sinon null.
          notice: z.string().nullable().default(null),
        })
        .strict(),
    ),
  })
  .strict();
export type ResolveResponseV1 = z.infer<typeof ResolveResponseV1>;


/**
 * Lecture d'un document entier : `GET /v1/document/:id` (Bearer, même limite de débit que `search`).
 * `detail` de `search` (d0/d1/d2) ne règle que la densité de l'extrait, toujours borné à 300 caractères :
 * le texte complet passe par cette route, pour que le client prouve un chiffre situé au-delà de l'extrait.
 */
export const DOCUMENT_TEXT_MAX_CHARS = 20_000;

/**
 * Identifiant accepté dans le chemin : identifiant de résultat (`dila-legi-LEGIARTI…`, morceau `…-0001`)
 * ou identifiant Légifrance seul (`LEGIARTI…`), ou clé d'œuvre / de version des bases serveur
 * (`legi:LEGIARTI…`). Lettres, chiffres, `_`, `-`, `:` et `@` seulement :
 * ni `/`, ni `.`, ni `%`, ni guillemet, ni espace (pas de traversée de chemin, pas
 * d'injection ; la base n'est de toute façon lue que par requêtes paramétrées).
 */
export const DocumentIdV1 = z.string().regex(/^[A-Za-z][A-Za-z0-9_:@-]{2,159}$/);

export const DocumentReadResponseV1 = z
  .object({
    baseVersion: z.string(),
    id: z.string(),
    /** Identifiant Légifrance de l'article (`LEGIARTI` + 12 chiffres), `null` s'il n'est pas connu. */
    legifranceId: z.string().regex(/^LEGIARTI\d{12}$/).nullable(),
    citation: z.string(),
    title: z.string(),
    articleNumber: z.string().nullable(),
    /** Date de début de la version servie (AAAA-MM-JJ). */
    versionDate: IsoDate.nullable(),
    state: VersionStateSchema,
    notice: z.string().nullable(),
    url: HttpsUrl,
    /** Source des données servies (pack officiel ou archive DILA) et lien Légifrance de l'article. */
    source: z.object({ kind: z.string().regex(/^[a-z0-9-]{1,40}$/), url: HttpsUrl }).strict(),
    text: z.string().max(DOCUMENT_TEXT_MAX_CHARS),
    truncated: z.boolean(),
    /**
     * Lecture par pages (`GET /v1/document/<id>?offset=N`) : présents SEULEMENT si la requête porte `offset`, pour que
     * les clients déjà installés (schéma strict) lisent sans changement la réponse sans paramètre.
     */
    offset: z.number().int().min(0).optional(),
    /** Position de la page suivante, `null` en fin de texte. */
    nextOffset: z.number().int().positive().nullable().optional(),
    publication: PublicationLevelV1.optional(),
  })
  .strict();
export type DocumentReadResponseV1 = z.infer<typeof DocumentReadResponseV1>;

/** Plus grande position acceptée dans `?offset=`. */
export const DOCUMENT_OFFSET_MAX = 10_000_000;

/**
 * Page de texte : au plus `DOCUMENT_TEXT_MAX_CHARS` caractères à partir de `offset`, coupée sur le dernier blanc des
 * 500 derniers caractères quand il y en a un (jamais au milieu d'un mot). `nextOffset` : début de la page suivante.
 */
export function documentPage(full: string, offset = 0): { text: string; truncated: boolean; nextOffset: number | null } {
  const lowSurrogate = (i: number) => i > 0 && i < full.length && (full.charCodeAt(i) & 0xfc00) === 0xdc00;
  let start = Math.min(Math.max(0, Math.floor(offset)), full.length);
  if (lowSurrogate(start)) start--; // jamais au milieu d'une paire de substitution
  let end = Math.min(full.length, start + DOCUMENT_TEXT_MAX_CHARS);
  if (end < full.length) {
    const window = full.slice(Math.max(start, end - 500), end);
    const blank = Math.max(window.lastIndexOf(" "), window.lastIndexOf("\n"));
    if (blank > 0) end = end - window.length + blank + 1;
    else if (lowSurrogate(end)) end--;
  }
  const more = end < full.length;
  return { text: full.slice(start, end), truncated: more, nextOffset: more ? end : null };
}

export const LinksResponseV1 = z
  .object({
    baseVersion: z.string(),
    id: z.string(),
    links: z.array(
      z
        .object({
          type: EdgeTypeSchema,
          target: z.union([IdentRef, z.object({ raw: z.string().max(200) }).strict()]),
          citation: z.string().nullable(),
          origin: z.enum(["producer", "extraction"]),
          confidence: z.number().min(0).max(1),
        })
        .strict(),
    ),
  })
  .strict();
export type LinksResponseV1 = z.infer<typeof LinksResponseV1>;

/** Cible d'une citation : document du catalogue (version applicable) ou référence brute non résolue. */
const CitationTargetV1 = z.union([
  z.object({ id: z.string(), workId: z.string(), citation: z.string() }).strict(),
  z.object({ raw: z.string() }).strict(),
]);
export const CitationsResponseV1 = z
  .object({
    baseVersion: z.string(),
    id: z.string(),
    direction: z.enum(["in", "out"]),
    links: z.array(
      z
        .object({
          type: EdgeTypeSchema,
          origin: z.enum(["producer", "extraction"]),
          confidence: z.number().min(0).max(1),
          target: CitationTargetV1,
        })
        .strict(),
    ),
    /** Plus de liens que `limit` : la liste est coupée. */
    truncated: z.boolean(),
  })
  .strict();
export type CitationsResponseV1 = z.infer<typeof CitationsResponseV1>;

export interface TocNodeV1 {
  title: string;
  articleCount: number;
  first: string | null;
  last: string | null;
  children: TocNodeV1[];
}
const TocNodeV1: z.ZodType<TocNodeV1> = z.lazy(() =>
  z
    .object({
      title: z.string(),
      articleCount: z.number().int().nonnegative(),
      first: z.string().nullable(),
      last: z.string().nullable(),
      children: z.array(TocNodeV1),
    })
    .strict(),
);
export const TocResponseV1 = z
  .object({
    baseVersion: z.string(),
    code: z.string(),
    nodes: z.array(TocNodeV1),
    /** Sommaire coupé au-delà du nombre maximal de sections. */
    truncated: z.boolean(),
  })
  .strict();
export type TocResponseV1 = z.infer<typeof TocResponseV1>;

const NeighborV1 = z.object({ id: z.string(), num: z.string(), citation: z.string() }).strict();
export const NeighborsResponseV1 = z
  .object({
    baseVersion: z.string(),
    id: z.string(),
    previous: NeighborV1.nullable(),
    next: NeighborV1.nullable(),
    section: z.array(z.string()),
  })
  .strict();
export type NeighborsResponseV1 = z.infer<typeof NeighborsResponseV1>;

export const StatusResponseV1 = z
  .object({
    baseVersion: z.string(),
    generatedAt: z.string(),
    blocks: z.array(
      z
        .object({ blockId: z.string(), blockVersion: z.string(), docCount: z.number().int() })
        .strict(),
    ),
    embeddingId: z.string().nullable(),
    syncing: z.boolean(),
  })
  .strict();
export type StatusResponseV1 = z.infer<typeof StatusResponseV1>;

export const ApiErrorCode = z.enum([
  "invalid_request",
  "unauthorized",
  "forbidden",
  "rate_limited",
  "unsupported_jurisdiction",
  "payload_too_large",
  "not_ready",
  "not_found",
  "internal",
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCode>;

/** Limite du contrat dépassée, nommée avec sa valeur (texte fixe, jamais d'écho de l'entrée). */
export const ApiErrorLimitV1 = z
  .object({ name: z.enum(["searchBatchKSum", "kMax", "queryChars", "getIdsMax", "bodyBytes"]), max: z.number().int().positive() })
  .strict();
export type ApiErrorLimitV1 = z.infer<typeof ApiErrorLimitV1>;

/** Jamais de message libre ni d'écho de l'entrée ; `limit` seulement quand une borne du contrat est dépassée. */
export const ApiErrorV1 = z.object({ error: ApiErrorCode, limit: ApiErrorLimitV1.optional() }).strict();
export type ApiErrorV1 = z.infer<typeof ApiErrorV1>;

/** `POST /v1/search:batch` : nombre maximal de recherches par lot. */
export const SEARCH_BATCH_MAX = 20;
/** Corps d'un lot : au plus `SEARCH_BATCH_MAX` corps de recherche. */
export const SEARCH_BATCH_BODY_BYTES = SEARCH_BATCH_MAX * DEFAULT_LIMITS.bodyBytes;

/**
 * Requête de `POST /v1/search:batch`. Seule l'enveloppe est validée ici : chaque élément est validé à part par le
 * serveur (`SearchRequestV1`), et un élément invalide reçoit sa propre réponse 400 sans bloquer les autres.
 */
export const SearchBatchRequestV1 = z.object({ queries: z.array(z.unknown()).min(1).max(SEARCH_BATCH_MAX) }).strict();
export type SearchBatchRequestV1 = { queries: Array<z.input<typeof SearchRequestV1>> };

/** Une entrée par requête, dans l'ordre : 200 avec sa réponse, ou son statut d'erreur (429 : `retryAfterSec`). */
export const SearchBatchItemV1 = z.union([
  z.object({ status: z.literal(200), response: SearchResponseV1 }).strict(),
  z
    .object({
      status: z.number().int().min(400).max(599),
      error: ApiErrorCode,
      retryAfterSec: z.number().int().positive().optional(),
      limit: ApiErrorLimitV1.optional(),
    })
    .strict(),
]);
export type SearchBatchItemV1 = z.infer<typeof SearchBatchItemV1>;

export const SearchBatchResponseV1 = z.object({ results: z.array(SearchBatchItemV1).max(SEARCH_BATCH_MAX) }).strict();
export type SearchBatchResponseV1 = z.infer<typeof SearchBatchResponseV1>;

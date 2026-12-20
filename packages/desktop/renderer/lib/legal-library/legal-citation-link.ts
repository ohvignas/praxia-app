/**
 * Codes reconnus, numéro d'article, requête envoyée à la bibliothèque et comparaison avec un résultat. La lecture d'une
 * référence dans une phrase (et la décision de l'ouvrir ou non) est dans `legal-citation-reader.ts`.
 */

/**
 * Liste FERMÉE des codes reconnus (titres officiels Légifrance). Une référence n'est lue que si son titre est l'un
 * d'eux, au début d'un mot : aucun texte libre de la réponse (nom, phrase) ne peut devenir une requête. Contient au
 * moins les codes indexés par le service juridique (`DEFAULT_DILA_CODES`, vérifié par un test).
 */
export const KNOWN_CODE_TITLES: readonly string[] = [
  "Code du travail",
  "Code civil",
  "Code de commerce",
  "Code de procédure civile",
  "Code pénal",
  "Code de procédure pénale",
  "Code de la sécurité sociale",
  "Code de la consommation",
  "Code de justice administrative",
  "Code général des impôts",
  "Livre des procédures fiscales",
  "Code de l'environnement",
  "Code de la santé publique",
  "Code de l'urbanisme",
  "Code de la construction et de l'habitation",
  "Code des assurances",
  "Code monétaire et financier",
  "Code de la propriété intellectuelle",
  "Code de l'action sociale et des familles",
  "Code de l'éducation",
  "Code général des collectivités territoriales",
  "Code de l'entrée et du séjour des étrangers et du droit d'asile",
  "Code des procédures civiles d'exécution",
  "Code de la route",
  "Code de la mutualité",
  "Code des transports",
  "Code de l'énergie",
  "Code de la commande publique",
  "Code des relations entre le public et l'administration",
  "Code général de la propriété des personnes publiques",
  "Code rural et de la pêche maritime",
  "Code de l'organisation judiciaire",
  "Code de la défense",
  "Code électoral",
  "Code du sport",
  "Code du tourisme",
  "Code forestier",
  "Code minier",
  "Code des postes et des communications électroniques",
  "Code de la voirie routière",
  "Code du patrimoine",
  "Code des douanes",
  "Code de l'expropriation pour cause d'utilité publique",
  "Code de la sécurité intérieure",
  "Code de la justice pénale des mineurs",
  "Code pénitentiaire",
  "Code du cinéma et de l'image animée",
  "Code de l'artisanat",
];

/** Titres usuels qui ne sont pas des codes : ils renvoient au code qui contient les articles. */
const CODE_TITLE_ALIASES: Readonly<Record<string, string>> = {
  "Code des baux commerciaux": "Code de commerce",
};

/** Plafond de la requête envoyée à la bibliothèque (règle du projet : des termes de 120 caractères au plus). */
export const ARTICLE_QUERY_MAX_CHARS = 120;

export function titleKey(title: string): string {
  return title.normalize("NFC").replace(/[’]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
}

export const CANONICAL_BY_KEY = new Map<string, string>([
  ...KNOWN_CODE_TITLES.map((t) => [titleKey(t), t] as const),
  ...Object.entries(CODE_TITLE_ALIASES).map(([alias, code]) => [titleKey(alias), code] as const),
]);

/** Source de motif insensible à la casse : le motif entier reste sensible, pour distinguer « 289 A » de « 9 a été ». */
export function anyCase(text: string): string {
  return [...text]
    .map((c) => (c.toLowerCase() !== c.toUpperCase() ? `[${c.toLowerCase()}${c.toUpperCase()}]` : c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("");
}

function titleSource(title: string): string {
  return anyCase(title).replace(/'/g, "['’]").replace(/ /g, "\\s{1,3}");
}

export const CODE_ALTERNATION = [...KNOWN_CODE_TITLES, ...Object.keys(CODE_TITLE_ALIASES)]
  .sort((a, b) => b.length - a.length)
  .map(titleSource)
  .join("|");

/** Tout tiret, typographique compris (« 1231‑1 » s'écrit souvent avec U+2011) ; ramené à « - » par `normalizeArticleRef`. */
export const DASH = "[\\p{Pd}\\u2212]";
const oneOf = (words: readonly string[]): string => `(?:${words.map(anyCase).join("|")})`;
export const LATIN_SUFFIX =
  `(?:${oneOf(["bis", "ter", "quater", "quinquies", "sexies", "septies", "octies", "nonies"])}` +
  `|${oneOf(["un", "duo", "ter", "quater", "quinque", "quin", "sex", "sept", "octo", "novo"])}?${oneOf(["decies", "vicies", "tricies"])})`;
/**
 * Numéro sans suffixe : lettre facultative (L, R, D, A ; « R* » accepté), 1 à 5 chiffres, au plus 4 groupes de 1 à 4 chiffres
 * reliés par des tirets. Borné : un nombre démesuré n'est pas une référence.
 */
export const ARTICLE_BASE = `(?:[LRDAlrda]\\.?[^\\S\\r\\n]?\\*?[^\\S\\r\\n]?)?\\d{1,5}(?:${DASH}\\d{1,4}){0,4}`;

export interface ArticleIdentity {
  /** Titre officiel du code (forme de la liste fermée). */
  codeTitle: string;
  articleRef: string;
}

export function normalizeArticleRef(text: string): string {
  const raw = text.replace(/[\p{Pd}\u2212]/gu, "-");
  // Sans quantificateur imbriqué : chiffres et tirets, puis on garde les groupes de chiffres de tête.
  const m = raw.match(/([LRDA])?\.?\s?\*?\s?(\d[\d-]*)/i);
  if (!m) return raw.replace(/\s+/g, "").replace(/\./g, "").toUpperCase();
  const parts = m[2]!.split("-");
  const end = parts.indexOf("");
  const suffixes = raw
    .slice(m.index! + m[0].length)
    .split(/\s+/)
    .filter(Boolean)
    .map((s) => (/^(?!BIS$|TER$)[A-Z]{1,3}$/.test(s) ? s : s.toLowerCase()));
  return [`${(m[1] ?? "").toUpperCase()}${(end === -1 ? parts : parts.slice(0, end)).join("-")}`, ...suffixes].join(" ");
}

/* eslint-disable security/detect-non-literal-regexp -- motifs construits à partir de la liste fermée ci-dessus */
const CANONICAL_NUM = `[LRDA]?\\d{1,5}(?:-\\d{1,4}){0,4}(?: (?:${LATIN_SUFFIX}(?:-\\d{1,2})?|[A-Z]{1,2}|Z[A-Z]{2})){0,4}`;
/** Requête construite par `buildLegalCitationSearchQuery`, ou son ancienne forme (« Code civil 1240 ») : rien d'autre autour. */
const QUERY_PATTERN = new RegExp(`^article (${CANONICAL_NUM}) du (${CODE_ALTERNATION})$`, "u");
const OLD_QUERY_PATTERN = new RegExp(`^(${CODE_ALTERNATION}) (${CANONICAL_NUM})$`, "u");
/**
 * Citation officielle entière d'un article (résultat de recherche, source d'une réponse) : « Code de la route., art. L121-3 »,
 * « Code général des impôts, CGI., art. 289 A (modifié le 2020-01-01) », « Code de commerce · Article L145-9 ».
 */
const OFFICIAL_PATTERN = new RegExp(
  `^(${CODE_ALTERNATION})(?:, CGI)?(?: \\(nouveau\\))?\\.?(?:, ${anyCase("art")}(?:${anyCase("icle")}|\\.) ?| · (?:${anyCase("article")} )?)` +
    `(${ARTICLE_BASE}(?:[^\\S\\r\\n]{1,3}(?:${LATIN_SUFFIX}(?:${DASH}\\d{1,2})?|[A-Z]{1,3})){0,5})(?: \\(([^()]{1,80})\\))?$`,
  "u",
);
/* eslint-enable security/detect-non-literal-regexp */

/** Relit une requête de la bibliothèque (adresse `?article=`) ; `null` pour tout autre texte. */
export function parseArticleQuery(query: string): ArticleIdentity | null {
  const now = QUERY_PATTERN.exec(query);
  const m = now ?? OLD_QUERY_PATTERN.exec(query);
  const codeTitle = m && CANONICAL_BY_KEY.get(titleKey(now ? m[2]! : m[1]!));
  return codeTitle ? { codeTitle, articleRef: normalizeArticleRef(now ? m[1]! : m[2]!) } : null;
}

/** Citation officielle, avec sa mention d'état (« modifié le 2020-01-01 ») s'il y en a une ; `null` pour tout autre texte. */
export function parseOfficialCitation(citation: string): (ArticleIdentity & { state?: string }) | null {
  const m = OFFICIAL_PATTERN.exec(citation.trim());
  const codeTitle = m && CANONICAL_BY_KEY.get(titleKey(m[1]!));
  return codeTitle ? { codeTitle, articleRef: normalizeArticleRef(m[2]!), ...(m[3] ? { state: m[3] } : {}) } : null;
}

export function buildPraxiaLegalHref(codeTitle: string, articleRef: string): string {
  // Hash relatif : passe le filtre de sécurité react-markdown (contrairement à praxia-legal:).
  return `#praxia-legal/${encodeURIComponent(codeTitle)}/${encodeURIComponent(articleRef)}`;
}

export function parsePraxiaLegalHref(
  href: string,
): { codeTitle: string; articleRef: string } | null {
  const hashPrefix = "#praxia-legal/";
  if (href.startsWith(hashPrefix)) {
    const rest = href.slice(hashPrefix.length);
    const slash = rest.indexOf("/");
    if (slash <= 0) return null;
    try {
      return {
        codeTitle: decodeURIComponent(rest.slice(0, slash)),
        articleRef: decodeURIComponent(rest.slice(slash + 1)),
      };
    } catch {
      return null;
    }
  }
  if (!href.startsWith("praxia-legal:")) return null;
  const rest = href.slice("praxia-legal:".length);
  const slash = rest.indexOf("/");
  if (slash <= 0) return null;
  try {
    return {
      codeTitle: decodeURIComponent(rest.slice(0, slash)),
      articleRef: decodeURIComponent(rest.slice(slash + 1)),
    };
  } catch {
    return null;
  }
}

/**
 * « article L1234-1 du Code du travail » : le serveur juridique ne lit une référence exacte que dans cet ordre, « article »
 * compris. « Code du travail L1234-1 » y devient une recherche de mots, où l'article demandé peut manquer.
 */
export function buildLegalCitationSearchQuery(codeTitle: string, articleRef: string): string {
  return `article ${articleRef} du ${codeTitle}`;
}

/**
 * Titres « usuels » de l'IA vs titres indexés dans le pack (égalité stricte côté FTS).
 * Ex. « Code des baux commerciaux » → articles L145-* du Code de commerce.
 */
export function resolveCodeTitleCandidates(codeTitle: string): string[] {
  const normalized = codeTitle.trim().replace(/\s+/g, " ");
  const aliases: Record<string, string[]> = {
    "Code des baux commerciaux": ["Code de commerce"],
  };
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of [normalized, ...(aliases[normalized] ?? [])]) {
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

/**
 * Rang d'une version d'article : 0 en vigueur sans mention, 1 en vigueur avec une mention (fin déjà datée, par exemple), 2 tout
 * autre état (à venir, modifiée, abrogée, annulée, périmée…). Seul ce qui est reconnu comme en vigueur vaut 0 ou 1.
 */
export function versionRank(version: { citation: string; notice?: string | null }): 0 | 1 | 2 {
  const state = parseOfficialCitation(version.citation)?.state;
  if (!state && !version.notice) return 0;
  const end = /^abrogé à compter du (\d{4}-\d{2}-\d{2})$/.exec(state ?? "")?.[1];
  const stillInForce =
    (!state || (end !== undefined && end > new Date().toISOString().slice(0, 10))) &&
    (!version.notice || /^abrogation prévue|^entrée en vigueur différée, effective|^Préversion :/.test(version.notice));
  return stillInForce ? 1 : 2;
}

/**
 * La citation officielle d'un résultat désigne-t-elle exactement cet article : même code ET même numéro entier ? Ni
 * « L1234-10 », ni « 289 A » pour « 289 », ni le même numéro d'un autre code, ni une décision qui cite l'article.
 */
export function isCitedArticle(hitCitation: string, wanted: ArticleIdentity): boolean {
  const hit = parseOfficialCitation(hitCitation);
  return hit !== null && hit.codeTitle === wanted.codeTitle && hit.articleRef === wanted.articleRef;
}

export function isPraxiaLegalHref(href: string | undefined): boolean {
  return Boolean(href?.startsWith("#praxia-legal/") || href?.startsWith("praxia-legal:"));
}

// Requête envoyée au serveur juridique pour les générations « dossier entier » (analyses, conclusions).
//
// Décision produit : aucun nom propre ni donnée de l'affaire ne sort du poste. La requête est donc ASSEMBLÉE à partir
// d'un vocabulaire fermé écrit ici (notions juridiques, noms de codes), jamais extraite de l'affaire :
//   - la matière et le texte des pièces ne servent que de signal pour choisir quelles entrées retenir ;
//   - seule exception, bornée : un numéro d'article, au motif strict « article [L.|R.|D.] n(-n) du <code de la liste> ».
// La signature ne prend ni la consigne de génération (elle nomme le client et l'adversaire), ni le titre, ni les parties.
import { DEFAULT_LIMITS } from "@praxia/legal-api-contract";

/** Notions juridiques : forme canonique envoyée, et variantes reconnues dans l'affaire (sans accents, minuscules). */
const NOTIONS: ReadonlyArray<readonly [canonical: string, ...variants: string[]]> = [
  // Travail
  ["licenciement pour faute grave", "licencie pour faute grave", "licenciement pour fautes graves"],
  ["licenciement pour faute lourde"],
  ["licenciement sans cause réelle et sérieuse", "sans cause reelle et serieuse", "sans cause reelle ni serieuse"],
  ["licenciement pour motif économique", "licenciement economique"],
  ["licenciement pour inaptitude", "declare inapte", "avis d'inaptitude", "inaptitude au poste"],
  ["licenciement nul", "nullite du licenciement"],
  ["licenciement"],
  ["faute grave"],
  ["entretien préalable"],
  ["indemnité de licenciement", "indemnite legale de licenciement", "indemnite conventionnelle de licenciement"],
  ["indemnité compensatrice de préavis", "indemnite de preavis"],
  ["préavis"],
  ["rupture conventionnelle"],
  ["démission"],
  ["prise d'acte de la rupture", "prise d'acte"],
  ["résiliation judiciaire du contrat de travail", "resiliation judiciaire"],
  ["harcèlement moral"],
  ["harcèlement sexuel"],
  ["discrimination"],
  ["heures supplémentaires"],
  ["rappel de salaire", "rappels de salaire"],
  ["période d'essai"],
  ["contrat à durée déterminée", "cdd"],
  ["requalification du contrat de travail", "requalification en contrat a duree indeterminee", "requalification en cdi"],
  ["clause de non-concurrence", "clause de non concurrence"],
  ["obligation de sécurité de l'employeur", "obligation de securite"],
  ["accident du travail"],
  ["maladie professionnelle"],
  ["faute inexcusable de l'employeur", "faute inexcusable"],
  ["travail dissimulé"],
  ["mise à pied conservatoire", "mise a pied a titre conservatoire"],
  ["sanction disciplinaire"],
  // Baux
  ["bail d'habitation", "bail a usage d'habitation", "location a usage d'habitation"],
  ["bail commercial", "baux commerciaux"],
  ["congé pour vendre", "conge pour vente"],
  ["congé pour reprise"],
  ["congé du bailleur", "conge delivre par le bailleur", "conge donne par le bailleur"],
  ["loyers impayés", "loyer impaye", "impayes de loyer", "arriere de loyers"],
  ["clause résolutoire"],
  ["expulsion du locataire", "expulsion des occupants", "ordonner l'expulsion"],
  ["dépôt de garantie"],
  ["charges locatives", "charges recuperables"],
  ["logement décent", "logement indecent", "decence du logement"],
  ["état des lieux"],
  ["réparations locatives"],
  ["indemnité d'éviction"],
  ["renouvellement du bail"],
  ["révision du loyer"],
  ["trouble de jouissance", "troubles de jouissance"],
  // Responsabilité civile
  ["responsabilité civile délictuelle", "responsabilite delictuelle", "responsabilite extracontractuelle"],
  ["responsabilité du fait des choses", "garde de la chose", "gardien de la chose"],
  ["responsabilité du fait d'autrui"],
  ["responsabilité contractuelle"],
  ["responsabilité du fait des produits défectueux", "produit defectueux"],
  ["responsabilité médicale", "faute medicale"],
  ["accident de la circulation", "accident de la route"],
  ["préjudice corporel", "dommage corporel"],
  ["préjudice moral"],
  ["perte de chance"],
  ["lien de causalité"],
  ["réparation intégrale du préjudice", "reparation integrale"],
  ["faute de la victime"],
  ["trouble anormal de voisinage", "troubles anormaux de voisinage", "troubles de voisinage"],
  // Contrats
  ["inexécution du contrat", "inexecution contractuelle"],
  ["résolution du contrat", "resolution judiciaire"],
  ["nullité du contrat"],
  ["vice du consentement", "vices du consentement", "manoeuvres dolosives", "reticence dolosive"],
  ["garantie des vices cachés", "vice cache", "vices caches"],
  ["garantie légale de conformité", "defaut de conformite"],
  ["clause pénale"],
  ["force majeure"],
  ["mise en demeure"],
  ["obligation d'information", "devoir de conseil"],
  ["clause abusive", "clauses abusives"],
  ["cautionnement"],
  ["prescription extinctive", "prescription de l'action", "action prescrite", "delai de prescription"],
  ["enrichissement injustifié", "enrichissement sans cause"],
  // Construction, copropriété
  ["garantie décennale", "responsabilite decennale"],
  ["garantie de parfait achèvement"],
  ["réception des travaux"],
  ["malfaçons", "malfacon"],
  ["copropriété", "charges de copropriete"],
  // Famille, successions
  ["divorce"],
  ["prestation compensatoire"],
  ["pension alimentaire", "contribution a l'entretien et a l'education"],
  ["autorité parentale"],
  ["résidence de l'enfant", "residence habituelle de l'enfant", "residence alternee"],
  ["liquidation du régime matrimonial"],
  ["règlement de la succession", "ouverture de la succession", "actif successoral", "heritiers"],
  ["réserve héréditaire"],
  ["indivision"],
  // Affaires, consommation, procédure
  ["rupture brutale des relations commerciales"],
  ["concurrence déloyale"],
  ["procédure de sauvegarde"],
  ["redressement judiciaire"],
  ["liquidation judiciaire"],
  ["crédit à la consommation"],
  ["droit de rétractation"],
  ["référé"],
  ["exécution provisoire"],
  ["saisie-attribution"],
  ["injonction de payer"],
  ["expertise judiciaire"],
];

/** Codes auxquels un numéro d'article peut être rattaché (liste fermée). */
const CODES: readonly string[] = [
  "code civil",
  "code du travail",
  "code de commerce",
  "code de la consommation",
  "code de procédure civile",
  "code des procédures civiles d'exécution",
  "code pénal",
  "code de procédure pénale",
  "code de la sécurité sociale",
  "code des assurances",
  "code de la construction et de l'habitation",
  "code de la santé publique",
  "code rural et de la pêche maritime",
  "code monétaire et financier",
  "code de la route",
  "code de l'urbanisme",
  "code de la propriété intellectuelle",
  "code de l'action sociale et des familles",
  "code général des impôts",
];

const MAX_NOTIONS = 4;
const MAX_ARTICLES = 3;

/** Minuscules, sans accents, apostrophes droites, espaces simples : la forme sur laquelle on reconnaît. */
function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, " ");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Expression entière, bornée par des non-lettres : « Lebail » ne fait pas reconnaître « bail ». */
function phrase(text: string): RegExp {
  // eslint-disable-next-line security/detect-non-literal-regexp -- motif échappé, tiré du lexique écrit dans ce fichier
  return new RegExp(`(?<![a-z0-9])${escapeRegExp(fold(text))}(?![a-z0-9])`, "g");
}

const NOTION_MATCHERS = NOTIONS.map(([canonical, ...variants]) => ({
  canonical,
  patterns: [canonical, ...variants].map(phrase),
}));

/**
 * « article L. 1232-1 du code du travail ». Seule entrée venue des pièces, donc bornée à la forme d'un vrai numéro :
 * jamais de zéro en tête (ni date « 1985-03-12 », ni téléphone « 0612-345-678 ») ; avec préfixe L./R./D., 1 à 4 chiffres
 * et au plus trois suffixes de 1 à 3 chiffres ; sans préfixe, au plus deux suffixes de 1 à 2 chiffres (« 373-2-9 »).
 */
const ARTICLE_NUMBER = "(?:([lrd])\\.? ?([1-9]\\d{0,3}(?:-[1-9]\\d{0,2}){0,3})|([1-9]\\d{0,3}(?:-[1-9]\\d?){0,2}))";

const CODE_MATCHERS = CODES.map((code) => ({
  code,
  // eslint-disable-next-line security/detect-non-literal-regexp -- motif échappé, tiré de la liste écrite dans ce fichier
  pattern: new RegExp(
    `(?<![a-z0-9])articles? ${ARTICLE_NUMBER}(?![\\d-])(?: et suivants)? du ${escapeRegExp(fold(code))}(?![a-z0-9])`,
    "g",
  ),
}));

// eslint-disable-next-line security/detect-unsafe-regex -- quantificateurs bornés, entrée d'au plus 500 caractères
const ARTICLE_IN_QUERY = /^(?:[LRD]\. [1-9]\d{0,3}(?:-[1-9]\d{0,2}){0,3}|[1-9]\d{0,3}(?:-[1-9]\d?){0,2})$/;

function count(text: string, patterns: readonly RegExp[]): number {
  let n = 0;
  for (const p of patterns) n += text.match(p)?.length ?? 0;
  return n;
}

/**
 * Fabrique la requête à partir de la matière et du texte des pièces, ou `null` si l'affaire ne porte aucune notion
 * connue (alors rien n'est envoyé). Déterministe. La sortie ne contient que des entrées du vocabulaire fermé.
 */
export function buildCaseLegalQuery(input: { matter: string; texts: readonly string[] }): string | null {
  const matter = fold(input.matter);
  const body = fold(input.texts.join("\n"));

  const found = NOTION_MATCHERS.map((m, index) => ({
    index,
    canonical: m.canonical,
    inMatter: count(matter, m.patterns) > 0,
    hits: count(body, m.patterns),
  })).filter((n) => n.inMatter || n.hits > 0);
  // Une notion contenue dans une autre retenue ne dit rien de plus (« licenciement » sous « licenciement pour faute grave »).
  const distinct = found.filter((n) => !found.some((o) => o !== n && o.canonical.includes(n.canonical)));
  const notions = distinct
    .sort((a, b) => Number(b.inMatter) - Number(a.inMatter) || b.hits - a.hits || a.index - b.index)
    .slice(0, MAX_NOTIONS)
    .sort((a, b) => a.index - b.index)
    .map((n) => n.canonical);
  if (notions.length === 0) return null;

  const articleHits = new Map<string, number>();
  for (const { code, pattern } of CODE_MATCHERS) {
    for (const m of body.matchAll(pattern)) {
      const ref = `${code} article ${m[1] ? `${m[1].toUpperCase()}. ${m[2]}` : m[3]}`;
      articleHits.set(ref, (articleHits.get(ref) ?? 0) + 1);
    }
  }
  const articles = [...articleHits.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_ARTICLES)
    .map(([ref]) => ref)
    .sort();

  // On retire des éléments entiers, jamais un bout de mot ou de numéro.
  const parts = [...notions, ...articles];
  while (parts.length > 1 && parts.join(" ").length > DEFAULT_LIMITS.queryChars) parts.pop();
  const query = parts.join(" ");
  return isClosedVocabularyQuery(query) ? query : null;
}

const VOCABULARY: ReadonlySet<string> = new Set(
  [...NOTIONS.map(([canonical]) => canonical), ...CODES, "article"].flatMap((entry) => entry.split(" ")),
);

/**
 * Garde de structure, indépendante de la fabrication : chaque mot de la requête appartient au vocabulaire fermé, ou
 * est un numéro d'article au motif strict placé juste après « article ». Sinon la requête ne doit pas partir.
 */
export function isClosedVocabularyQuery(query: string): boolean {
  if (query.length === 0 || query.length > DEFAULT_LIMITS.queryChars) return false;
  const withoutArticles = query.replace(/(?<= article )(?:[LRD]\. )?[\d-]+(?= |$)/g, (ref) =>
    ARTICLE_IN_QUERY.test(ref) ? "" : ref,
  );
  return withoutArticles.split(" ").every((word) => word === "" || VOCABULARY.has(word));
}

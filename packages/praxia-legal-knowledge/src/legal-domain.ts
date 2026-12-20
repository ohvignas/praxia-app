// Classification du DOMAINE juridique d'une requête → code applicable.
//
// Problème mesuré (cf. docs/ops/dense-rag-productionization.md) : une notion comme
// « rupture conventionnelle » existe à l'identique dans plusieurs codes (travail,
// fonction publique, santé publique). Les scores FTS sont ex æquo et le dense les
// sépare mal → le bon article (Code du travail) se retrouve enterré sous des variantes
// d'autres codes. Connaître le domaine de la requête permet de REMONTER (de façon
// stable, sans casser l'ordre de pertinence) les articles du bon code.
//
// Conservateur PAR CONSTRUCTION : ne déclenche que sur un mot-clé explicite. Aucune
// correspondance → `null` → comportement de classement INCHANGÉ (dégradation propre).
// Premier code dont un mot-clé matche gagne ; l'ordre de la liste = priorité.

/** Entrée du lexique : un code officiel (préfixe de `codeTitle`) + ses mots-clés déclencheurs. */
interface DomainEntry {
  readonly code: string;
  readonly keywords: readonly string[];
}

// Ordre = priorité de désambiguïsation. Les domaines aux notions très spécifiques
// (travail, conso, commerce…) passent AVANT le civil (fourre-tout du droit commun),
// pour qu'« licenciement » route vers le travail et non vers une notion civile voisine.
const DOMAIN_LEXICON: readonly DomainEntry[] = [
  {
    code: "Code du travail",
    keywords: [
      "licenciement", "rupture conventionnelle", "conges payes", "conge paye",
      "periode d'essai", "preavis", "faute grave", "faute lourde", "demission",
      "prise d'acte", "heures supplementaires", "duree du travail", "duree legale du travail",
      "smic", "salaire minimum", "harcelement moral", "harcelement sexuel", "cdd", "cdi",
      "contrat de travail", "prud'hom", "prudhom", "inaptitude", "indemnite de licenciement",
      "convention collective", "temps partiel", "salarie", "employeur", "embauche",
      "comite social et economique", "rupture du contrat de travail", "salaire",
    ],
  },
  {
    code: "Code de la consommation",
    keywords: [
      "clause abusive", "droit de retractation", "demarchage", "credit a la consommation",
      "garantie legale de conformite", "consommateur", "demarchage telephonique",
    ],
  },
  {
    code: "Code de commerce",
    keywords: [
      "bail commercial", "fonds de commerce", "redressement judiciaire", "liquidation judiciaire",
      "societe commerciale", "sarl", "sas ", "concurrence deloyale", "effet de commerce",
      "registre du commerce", "gerant", "cession de parts", "procedure collective",
    ],
  },
  {
    code: "Code de la sécurité sociale",
    keywords: [
      "accident du travail", "maladie professionnelle", "cotisations sociales",
      "pension de retraite", "assurance maladie", "prestations sociales", "affiliation",
    ],
  },
  {
    code: "Code de procédure pénale",
    keywords: [
      "garde a vue", "detention provisoire", "mise en examen", "controle judiciaire",
      "perquisition", "instruction penale", "comparution immediate",
    ],
  },
  {
    code: "Code pénal",
    keywords: [
      "legitime defense", "escroquerie", "abus de confiance", "vol ", "violences",
      "homicide", "complicite", "recidive", "tentative", "recel", "menace", "peine",
      "infraction", "delit", "crime", "outrage", "denonciation calomnieuse",
    ],
  },
  {
    code: "Code de procédure civile",
    keywords: ["refere", "assignation", "exequatur", "peremption d'instance", "mise en etat"],
  },
  {
    code: "Code de la construction et de l'habitation",
    keywords: ["bail d'habitation", "copropriete", "loyer", "logement", "expulsion locative"],
  },
  {
    code: "Code civil",
    keywords: [
      "preuve", "prescription", "responsabilite", "vice cache", "dol", "force majeure",
      "nullite", "dommages-interets", "obligation", "contrat", "vente", "mandat",
      "succession", "donation", "testament", "divorce", "mariage", "filiation", "usufruit",
      "servitude", "propriete", "caution", "responsabilite du fait des choses",
      "trouble de voisinage", "vice du consentement", "indivision", "bail",
    ],
  },
];

/** Replie les accents + minuscules pour un matching robuste (« périmètre » ≈ « perimetre »). */
function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * Devine le code applicable à une requête, ou `null` si aucun mot-clé connu. Le
 * premier domaine (ordre du lexique) dont un mot-clé est CONTENU dans la requête
 * gagne. Retour = préfixe exact de `codeTitle` (ex. "Code du travail").
 */
export function classifyQueryDomain(query: string): string | null {
  const q = fold(query);
  for (const entry of DOMAIN_LEXICON) {
    if (entry.keywords.some((kw) => q.includes(fold(kw)))) return entry.code;
  }
  return null;
}

/**
 * True si le `codeTitle` d'un hit relève du `domain` classé. Comparaison repliée +
 * par préfixe (les codeTitle du pack ont parfois un point final : « Code du travail »
 * vs « Code de la sécurité sociale. »).
 */
export function codeTitleMatchesDomain(codeTitle: string | null | undefined, domain: string | null): boolean {
  if (!domain || !codeTitle) return false;
  return fold(codeTitle).startsWith(fold(domain));
}

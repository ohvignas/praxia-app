// Pseudonymisation OBLIGATOIRE de la question avant tout envoi au serveur juridique.
//
// Seul ce module fabrique un `PreparedQuery` : le client distant (`client.ts`) n'accepte
// rien d'autre, donc aucune chaîne brute ne peut partir (contrôle au typage).
//
// Pour une recherche juridique, une entité retirée n'a aucune valeur : on la SUPPRIME
// (au lieu de la remplacer par « [personne 1] », qui ne ferait que bruiter la recherche).
//
// Trois couches, de la plus sûre à la plus large :
//   1. `@praxia/pii-detector.detect` en mode STRICT : regex (email, téléphone, IBAN, NIR,
//      SIRET, n° RG…) + GLiNER (noms, sociétés, adresses), enregistré dans le processus
//      backend par `pii-bootstrap.ts`. GLiNER indisponible ⇒ refus `detector_unavailable`.
//   2. Heuristique déterministe sur les noms propres (GLiNER ne tourne pas toujours) :
//      civilités suivies de noms (« Maître Jeanne Dupuis », « M. Karim Benali »), et tout
//      mot à majuscule absent du lexique juridique (codes, juridictions, institutions).
//      Seule exception : formes sociales, CDI et CDD en emploi générique (« une SAS ou une
//      SARL »), liste fermée de `legal-forms.ts`.
//   3. Contrôle final : aucune valeur retirée ne doit subsister, et la regex ne doit plus
//      rien trouver ; sinon refus (rien ne part).
//
// Risque résiduel connu : recouvrement avec les faits du dossier (dates, montants).
import { detect as defaultDetect, detectSync, type DetectionResult } from "@praxia/pii-detector";
import { DEFAULT_LIMITS } from "@praxia/legal-api-contract";
import { backendGlinerStatus, type BackendGlinerStatus } from "../pii-bootstrap.js";
import { readableFormSpans, staysReadable } from "./legal-forms.js";

export type PreparedQuery = string & { readonly __prepared: unique symbol };

export type PrepareResult =
  | { ok: true; query: PreparedQuery; removedCount: number }
  | { ok: false; reason: "empty_after_redaction" | "residual_pii" | "detector_unavailable" | "detector_downloading" | "possible_name"; removedCount: number };

export interface PrepareDeps {
  detect?: (text: string) => Promise<DetectionResult>;
  /** État de l'approvisionnement du modèle GLiNER (téléchargement en cours ?). */
  detectorStatus?: () => BackendGlinerStatus;
}

/** Mots à majuscule gardés : vocabulaire juridique et institutionnel, jamais un nom de personne. */
const LEGAL_LEXICON = new Set(
  [
    "code", "codes", "cour", "cours", "cass", "cassation", "conseil", "conseils", "constitution",
    "constitutionnel", "constitutionnelle", "état", "etat", "république", "republique", "française",
    "francaise", "français", "francais", "france", "tribunal", "tribunaux", "prud'hommes", "prud’hommes",
    "prudhommes", "chambre", "sociale", "civile", "commerciale", "criminelle", "mixte", "assemblée",
    "assemblee", "plénière", "pleniere", "loi", "lois", "décret", "decret", "décrets", "ordonnance",
    "ordonnances", "arrêté", "arrete", "circulaire", "article", "articles", "art", "livre", "titre",
    "chapitre", "section", "sous-section", "paragraphe", "annexe", "alinéa", "alinea", "convention",
    "conventions", "collective", "collectives", "nationale", "accord", "accords", "union", "européenne",
    "europeenne", "européen", "europeen", "journal", "officiel", "légifrance", "legifrance", "sécurité",
    "securite", "inspection", "travail", "ministère", "ministere", "ministre", "gouvernement",
    "parlement", "sénat", "senat", "défenseur", "defenseur", "droits", "droit", "bulletin", "préambule",
    "preambule", "déclaration", "declaration", "homme", "citoyen", "charte", "traité", "traite",
    "règlement", "reglement", "directive", "jurisprudence", "doctrine", "question", "prioritaire",
    "constitutionnalité", "constitutionnalite", "appel", "administrative", "administratif",
    "judiciaire", "commerce", "première", "premiere", "deuxième", "deuxieme", "troisième", "troisieme",
    "civ", "soc", "com", "crim", "ass", "plén", "plen", "ch", "req", "ce", "ca", "cj", "cjue", "cedh",
    "tfue", "ue", "jo", "jorf", "boi", "bofip", "cgi", "cpc", "cpp", "css", "casf", "ceseda", "cdi", "cdd",
    "smic", "rgpd", "cse", "chsct", "urssaf", "cph", "qpc", "tgi", "tj", "ti", "ta", "caa", "ecli", "nor",
    "celex", "idcc", "tva", "ir", "is", "ifi", "dc", "qpc", "inc", "legiarti", "legitext", "jorftext",
    "kali", "kalitext", "kaliarti", "cetatext", "juritext", "syntec", "sap", "pacs", "pme", "tpe",
    // Débuts de phrase usuels d'une question de droit.
    "quel", "quelle", "quels", "quelles", "quand", "comment", "pourquoi", "est-ce", "peut-on",
    "existe-t-il", "dans", "pour", "selon", "sur", "en", "le", "la", "les", "un", "une", "des", "du",
    "de", "l", "d", "un", "si", "après", "apres", "avant", "depuis", "lorsque", "licenciement",
    "rupture", "délai", "delai", "prescription", "indemnité", "indemnite", "contrat",
    // Revue T12 (B1) : un mot seul à majuscule en tête de phrase, hors lexique, fait refuser
    // l'envoi ; ces débuts de phrase usuels restent donc admis.
    "mon", "ma", "mes", "notre", "nos", "votre", "vos", "son", "sa", "ses", "leur", "leurs", "ce", "cet",
    "cette", "ces", "il", "elle", "ils", "elles", "on", "nous", "vous", "je", "j", "y", "a", "à", "au",
    "aux", "et", "ou", "mais", "donc", "or", "ni", "car", "que", "qu", "qui", "quoi", "dont", "où",
    "combien", "lequel", "laquelle", "lesquels", "lesquelles", "faut-il", "peut-il", "peut-elle",
    "doit-il", "doit-elle", "est-il", "est-elle", "y-a-t-il", "a-t-il", "quelles", "portée", "portee",
    "conditions", "condition", "régime", "regime", "validité", "validite", "nullité", "nullite",
    "effets", "effet", "obligation", "obligations", "responsabilité", "responsabilite", "préavis",
    "preavis", "procédure", "procedure", "salarié", "salarie", "salariée", "salariee", "employeur",
    "société", "societe", "bail", "divorce", "garde", "pension", "succession", "donation", "vente",
    "clause", "clauses", "sanction", "faute", "démission", "demission", "harcèlement", "harcelement",
    "calcul", "montant", "durée", "duree", "recours", "voies", "jurisprudences", "définition",
    "definition", "notion", "principe", "exceptions", "exception", "cas", "modalités", "modalites",
    "forme", "formalisme", "preuve", "charge", "compétence", "competence", "point", "texte", "textes",
    "existe", "peut", "doit", "faut", "est", "sont", "y", "merci", "bonjour", "rappel", "rappelle",
    "explique", "expliquez", "résume", "resume", "cite", "citez", "donne", "donnez", "trouve", "trouvez",
    "recherche", "cherche", "quid", "concernant", "suite", "malgré", "malgre", "sans", "avec", "entre",
  ].map((w) => w.toLowerCase()),
);

/** Civilités et titres : la civilité ET les noms qui suivent sont retirés. */
// Quantificateurs bornés ({0,4}), entrée bornée à MAX_INPUT_CHARS : pas de retour arrière exponentiel.
const HONORIFIC =
  // eslint-disable-next-line security/detect-unsafe-regex
  /(?<![\p{L}\d])(?:Ma[îi]tres?|Mes?|MM|M|Mmes?|Mlles?|Monsieur|Messieurs|Madame|Mesdames|Mademoiselle|Dr|Docteur|Pr|Professeur)\.?\s+(?:(?:de|du|des|d['’]|le|la|van|von|ben|el|al)\s*)?\p{Lu}[\p{L}'’-]*(?:[\s-]+(?:(?:de|du|des|d['’]|le|la|van|von|ben|el|al)\s*)?\p{Lu}[\p{L}'’-]*){0,4}/gu;

/**
 * ECLI français au motif strict (identifiant européen de jurisprudence) : c'est l'identifiant public d'une décision
 * publiée, il sort tel quel. Formes fermées, sans lettres libres (un nom ne peut pas s'y glisser) :
 * - Conseil constitutionnel : `ECLI:FR:CC:2017:2017.676.QPC` (suffixe de la liste connue) ;
 * - Cour de cassation : `ECLI:FR:CCASS:2020:SO00001`, `…:C300123` (1 ou 2 lettres de chambre puis chiffres) ;
 * - Conseil d'État, cours administratives d'appel, tribunaux administratifs : `ECLI:FR:CECHR:2019:412345.20190312`,
 *   `ECLI:FR:CAAPA:2019:19PA01234.20190312`, `ECLI:FR:TAPAR:2019:1901234.20190312`.
 * Une autre forme n'a aucune exemption : elle est préparée comme le reste de la phrase. Le reste de la phrase est
 * toujours préparé comme avant.
 */
const ECLI_CC = "CC:\\d{4}:(?:\\d{4}|\\d{2})\\.\\d{1,4}\\.(?:QPC|DC|L|LP|ORGA|AUTR|I|SUP|AR16|FNR|ELEC|AN|SEN|PDR|REF|D|LOM|NOM|RIP)";
const ECLI_CASS = "CCASS:\\d{4}:[A-Z]{1,2}\\d{5,6}";
const ECLI_ADMIN =
  "(?:CE(?:ASS|SEC|CHR|CHS|SJS|ORD|SSR)?|CAA(?:BX|DA|LY|MA|NC|NT|PA|VE|TL)|TA[A-Z]{2,3}):\\d{4}:(?:\\d{6,7}|\\d{2}[A-Z]{2}\\d{5})\\.\\d{8}";
export const ECLI_STRICT_RE = new RegExp(`(?<![\\p{L}\\d])ECLI:FR:(?:${ECLI_CC}|${ECLI_CASS}|${ECLI_ADMIN})(?![\\p{L}\\d]|\\.[\\p{L}\\d])`, "gu");

function ecliSpans(text: string): Span[] {
  return [...text.matchAll(ECLI_STRICT_RE)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

/** Retire de `spans` les parties qui tombent dans un ECLI (une détection qui déborde garde sa partie hors ECLI). */
function outsideOf(spans: Span[], protectedSpans: Span[]): Span[] {
  let out = spans;
  for (const p of protectedSpans) {
    out = out.flatMap((s) => {
      if (s.end <= p.start || s.start >= p.end) return [s];
      const parts: Span[] = [];
      if (s.start < p.start) parts.push({ start: s.start, end: p.start });
      if (s.end > p.end) parts.push({ start: p.end, end: s.end });
      return parts;
    });
  }
  return out.filter((s) => s.end > s.start);
}

/** Mot commençant par une majuscule (début de mot, y compris après une apostrophe). */
const CAP_WORD = /(?<![\p{L}\d])\p{Lu}[\p{L}'’-]*/gu;

interface Span {
  start: number;
  end: number;
}

function isSentenceStart(text: string, index: number): boolean {
  const before = text.slice(0, index).replace(/[\s«"“(]+$/u, "");
  return before.length === 0 || /[.!?:;\n]$/u.test(before);
}

function inLexicon(word: string): boolean {
  const w = word.toLowerCase().replace(/[’]/g, "'");
  if (LEGAL_LEXICON.has(w)) return true;
  // « d'État », « l'Union » : le mot après l'apostrophe.
  const tail = w.split("'").pop() ?? w;
  return LEGAL_LEXICON.has(tail);
}

/**
 * Spans des noms propres présumés (heuristique déterministe, couche 2), et mots ambigus :
 * un mot seul à majuscule en tête de phrase, hors lexique (« Lemarchand a signé… »).
 */
function properNounSpans(text: string, protectedSpans: Span[] = []): { spans: Span[]; ambiguous: Span[] } {
  const spans: Span[] = [];
  const ambiguous: Span[] = [];
  const isProtected = (start: number) => protectedSpans.some((p) => start >= p.start && start < p.end);
  for (const m of text.matchAll(HONORIFIC)) {
    spans.push({ start: m.index, end: m.index + m[0].length });
  }
  const words = [...text.matchAll(CAP_WORD)]
    .map((m) => ({ start: m.index, end: m.index + m[0].length, word: m[0] }))
    .filter((w) => !isProtected(w.start));
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (w.word.length < 2) continue; // « L. 1234-5 », « R. » : préfixes d'article
    if (inLexicon(w.word)) continue;
    const next = words[i + 1];
    const followedByCap =
      next !== undefined && !inLexicon(next.word) && /^[\s-]+$/u.test(text.slice(w.end, next.start));
    // Un mot seul en tête de phrase, hors lexique, est ambigu (nom de famille ou mot courant ?) :
    // jamais gardé tel quel (revue T12, B1) ; l'appelant refuse l'envoi s'il n'est pas déjà masqué.
    if (isSentenceStart(text, w.start) && !followedByCap) {
      ambiguous.push({ start: w.start, end: w.end });
      continue;
    }
    spans.push({ start: w.start, end: w.end });
  }
  return { spans, ambiguous };
}

function mergeSpans(spans: Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}

/**
 * Formes sociales, CDI et CDD en emploi générique (`legal-forms.ts`) : ils restent dans la recherche. Un mot
 * qui figure aussi dans une valeur retirée (« SARL Verrinox ») est retiré partout, comme le contrôle final l'exige.
 */
function readableForms(text: string, detection: DetectionResult, candidates: Span[]): Span[] {
  const persons = detection.entities.filter((e) => e.type !== "organization");
  let kept = readableFormSpans(text).filter((r) => !persons.some((p) => p.start < r.end && r.start < p.end));
  for (;;) {
    const removed = candidates.filter((s) => !staysReadable(kept, s)).flatMap((s) => words(text.slice(s.start, s.end)));
    const next = kept.filter((r) => !words(text.slice(r.start, r.end)).some((w) => removed.includes(w)));
    if (next.length === kept.length) return kept;
    kept = next;
  }
}

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{M}]{3,}|\bsa\b/gu) ?? [];

function tidy(text: string): string {
  return text
    .replace(/\s+c\s*\/\s*(?=[\s,.;:]|$)/giu, " ") // « X c/ Y » une fois les noms retirés
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    // eslint-disable-next-line security/detect-unsafe-regex -- entrée bornée (MAX_INPUT_CHARS)
    .replace(/([,;:])(?:\s*[,;:])+/g, "$1")
    .replace(/^[\s,;:.]+/u, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trim();
}

/**
 * Prépare la question à envoyer au serveur juridique. Ne lève jamais ; ne journalise rien.
 */
/** Borne d'entrée avant les motifs (la sortie est de toute façon tronquée à 500 caractères). */
const MAX_INPUT_CHARS = 4000;

/**
 * Forme que `prepareLegalQuery` donne à une requête dont rien n'est masqué. Un appelant qui exige
 * `refuseIfRedacted` la passe d'abord par ici : un double espace ou « ? » ne compte pas comme un masquage.
 */
export function normalizeLegalQueryText(raw: string): string {
  const pass = (t: string) => truncate(tidy(t.slice(0, MAX_INPUT_CHARS).normalize("NFKC").replace(/\s+/g, " ").trim()), DEFAULT_LIMITS.queryChars);
  // Point fixe : `tidy` n'est pas idempotent (« c( )/ »), et prepareLegalQuery repasse sur la valeur envoyée.
  // Chaque passe raccourcit ou laisse intact, donc la boucle s'arrête.
  let prev = raw;
  let next = pass(raw);
  while (next !== prev) [prev, next] = [next, pass(next)];
  return next;
}

export async function prepareLegalQuery(raw: string, deps: PrepareDeps = {}): Promise<PrepareResult> {
  const text = raw.slice(0, MAX_INPUT_CHARS).normalize("NFKC").replace(/\s+/g, " ").trim();
  // Mode strict (T12) : GLiNER absent, en panne ou hors délai ⇒ refus, jamais de repli regex.
  const detectFn = deps.detect ?? ((t: string) => defaultDetect(t, { requireGliner: true }));
  let detection: DetectionResult;
  try {
    detection = await detectFn(text);
  } catch {
    const downloading = (deps.detectorStatus ?? backendGlinerStatus)().state === "downloading";
    return { ok: false, reason: downloading ? "detector_downloading" : "detector_unavailable", removedCount: 0 };
  }
  const eclis = ecliSpans(text);
  const detected = outsideOf(detection.entities.map((e) => ({ start: e.start, end: e.end })), eclis);
  const heuristic = properNounSpans(text, eclis);
  // B1 : nom possible non masqué par GLiNER ⇒ refus (l'agent reformule sans nom).
  const unmasked = heuristic.ambiguous.filter((a) => !detected.some((d) => d.start <= a.start && d.end >= a.end));
  const readable = readableForms(text, detection, [...detected, ...heuristic.spans, ...unmasked]);
  if (unmasked.some((a) => !staysReadable(readable, a))) {
    return { ok: false, reason: "possible_name", removedCount: 0 };
  }
  const spans = mergeSpans([...detected, ...heuristic.spans].filter((s) => !staysReadable(readable, s)));
  const removed = spans.map((s) => text.slice(s.start, s.end));
  let out = "";
  let cursor = 0;
  for (const s of spans) {
    out += text.slice(cursor, s.start) + " ";
    cursor = s.end;
  }
  out += text.slice(cursor);
  const query = truncate(tidy(out), DEFAULT_LIMITS.queryChars);

  // Couche 3 : contrôle final, rien ne part au moindre doute.
  const lower = query.toLowerCase();
  const residual = removed.some((v) =>
    v
      .split(/[\s,]+/u)
      .filter((part) => part.length >= 3 && !inLexicon(part) && !/^(?:ma[îi]tre|monsieur|madame|mademoiselle|docteur|professeur)$/iu.test(part))
      // eslint-disable-next-line security/detect-non-literal-regexp -- motif échappé (escapeRegExp)
      .some((part) => new RegExp(`(?<![\\p{L}\\d])${escapeRegExp(part.toLowerCase())}(?![\\p{L}\\d])`, "u").test(lower)),
  );
  if (residual || detectSync(query, { enableGliner: false }).entities.length > 0) {
    return { ok: false, reason: "residual_pii", removedCount: spans.length };
  }
  if ((query.match(/\p{L}/gu) ?? []).length < 3) {
    return { ok: false, reason: "empty_after_redaction", removedCount: spans.length };
  }
  return { ok: true, query: query as PreparedQuery, removedCount: spans.length };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

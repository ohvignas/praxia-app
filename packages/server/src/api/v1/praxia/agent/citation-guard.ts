/**
 * Contrôle et masquage des citations de la réponse finale (module pur, sans I/O).
 *
 * Constat (smoke 2026-11-15) : après une recherche dans la bibliothèque juridique, le modèle
 * cite des articles, des taux/durées ou des arrêts ABSENTS des extraits renvoyés. On compare
 * chaque élément extrait de la réponse (cf. citation-extract.ts) aux textes renvoyés par les
 * outils du tour et à la question de l'avocat :
 *  - article ou chiffre absent des sources  -> `non_vérifié`
 *  - jurisprudence absente des sources      -> `bloqué`
 * `maskCitations` remplace ces éléments par CITATION_MASK : la valeur d'origine n'est jamais
 * conservée. Aucune règle de droit n'est codée ici : on vérifie seulement la PRÉSENCE.
 */
import {
  ART_LETTER,
  ART_NUM_RESPONSE,
  ART_NUM_SOURCE,
  YEAR,
  articleKey,
  dateKeys,
  figures,
  inAny,
  jurisprudence,
  norm,
  pourvoiKeys,
  tableRows,
  type CitationCheck,
  type CitationItem,
  type CitationKind,
  type Span,
  type TableRow,
} from "./citation-extract";

export type { CitationCheck, CitationItem, CitationKind, CitationStatus } from "./citation-extract";

/** Remplace tout article, chiffre ou arrêt non retrouvé dans les extraits de la bibliothèque. */
export const CITATION_MASK = "[non trouvé dans la bibliothèque]";

/**
 * Source rattachée à un article : le texte d'un article lu en entier (`lire_article`) ne prouve que
 * cet article, sous sa propre citation. Ses chiffres et dates ne valent que dans une phrase de la
 * réponse qui cite l'un des articles de `scope` ; les renvois du texte vers d'autres articles ne sont
 * pas des sources.
 */
export interface ScopedSource {
  /** Clés d'article (`articleKey`) de l'article lu, tirées de sa citation et de son titre. */
  scope: string[];
  text: string;
}

/** Texte de source : libre (sac de clés du tour) ou rattaché à un article. */
export type SourceText = string | ScopedSource;

export interface SourceIndex {
  articles: Set<string>;
  /** Chiffres prouvés par le texte d'un article lu, par clé d'article. */
  scopedFigures: Map<string, Set<string>>;
  /**
   * Lignes de tableau de l'article lu (`tableRows`), par clé d'article : chaque ligne porte les chiffres
   * (`N|unité`, unité tirée de l'en-tête) qu'elle prouve ENSEMBLE, avec leur colonne. Jamais versées dans `figures`.
   */
  scopedRows: Map<string, TableRow[]>;
  /** Chiffres de la question de l'avocat (ancres valables dans toute la réponse). */
  questionFigures: Set<string>;
  /** La question ne donne l'ancienneté qu'en mois ou en jours (`monthOnlySeniority`) : aucune ancre de question. */
  questionMonthOnly: boolean;
  figures: Set<string>;
  pourvois: Set<string>;
  dates: Set<string>;
  years: Set<string>;
  lower: string;
  /** Texte des sources, casse d'origine (noms propres). */
  raw: string;
}

/** Clés d'article citées dans `text` (même lecture que pour les sources libres). */
export function articleKeysOf(text: string): string[] {
  const t = norm(text);
  const keys = new Set<string>();
  for (const m of t.matchAll(ART_LETTER)) keys.add(articleKey(m));
  for (const m of t.matchAll(ART_NUM_SOURCE)) keys.add(`art.${m[1]}`);
  return [...keys];
}

/** Index des sources : sorties d'outils du tour (JSON sérialisé compris) + question de l'avocat. */
export function buildSourceIndex(input: readonly SourceText[], question = ""): SourceIndex {
  const idx: SourceIndex = {
    articles: new Set(), scopedFigures: new Map(), scopedRows: new Map(), questionFigures: new Set(), questionMonthOnly: false, figures: new Set(), pourvois: new Set(), dates: new Set(), years: new Set(), lower: "", raw: "",
  };
  const texts: string[] = [];
  if (question) {
    texts.push(question);
    const q = norm(question);
    const qFigs = figures(q);
    for (const f of qFigs) for (const k of f.keys) idx.questionFigures.add(k);
    idx.questionMonthOnly = monthOnlySeniority(q, qFigs).length > 0;
  }
  for (const t of input) {
    if (typeof t === "string") {
      texts.push(t);
      continue;
    }
    // Article lu : seul l'article lui-même est prouvé ; ses chiffres ne valent que sous sa citation.
    const body = norm(t.text).replace(/\\[nrt]/g, " ");
    const bodyKeys = figures(body).flatMap((f) => f.keys);
    const bodyRows = tableRows(body);
    for (const key of t.scope) {
      idx.articles.add(key);
      const set = idx.scopedFigures.get(key) ?? new Set<string>();
      for (const k of bodyKeys) set.add(k);
      idx.scopedFigures.set(key, set);
      idx.scopedRows.set(key, [...(idx.scopedRows.get(key) ?? []), ...bodyRows]);
    }
  }
  // Sorties doublement échappées (MCP) : les « \n » littéraux redeviennent des séparateurs.
  const all = norm(texts.join("\n")).replace(/\\[nrt]/g, " ");
  idx.raw = all;
  idx.lower = all.toLowerCase();
  for (const m of all.matchAll(ART_LETTER)) idx.articles.add(articleKey(m));
  for (const m of all.matchAll(ART_NUM_SOURCE)) idx.articles.add(`art.${m[1]}`);
  for (const f of figures(all)) for (const k of f.keys) idx.figures.add(k);
  for (const k of pourvoiKeys(all)) idx.pourvois.add(k);
  for (const k of dateKeys(all)) idx.dates.add(k);
  for (const m of all.matchAll(YEAR)) idx.years.add(m[1] ?? "");
  return idx;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** « constant » -> « Constant » ; « dupont c/ martin » -> « Dupont c/ Martin ». */
function capitalised(name: string): string {
  return name
    .split(/\s+/)
    .map((t) => (t === "c/" || t === "contre" || t === "et" ? t : t.replace(/^\p{L}/u, (l) => l.toUpperCase())))
    .join(" ");
}

/**
 * Nom d'arrêt : « arrêt <Nom> » ou « <Nom> c/ … » (« … c/ <Nom> »), le nom figurant CAPITALISÉ dans la
 * source. Un adjectif (« un salaire constant »), même près d'un mot de juridiction, ne suffit pas.
 */
function nameInSources(raw: string, name: string): boolean {
  const n = escapeRe(capitalised(name));
  const end = "(?![\\p{L}\\d])";
  const start = "(?<![\\p{L}\\d])";
  // eslint-disable-next-line security/detect-non-literal-regexp
  return new RegExp(
    `[Aa]rr[eê]ts?\\s+(?:(?:de\\s+principe|dit)\\s+)?${n}${end}|${start}${n}\\s+(?:c/|contre)\\s|(?:c/|contre)\\s+${n}${end}`,
    "u",
  ).test(raw);
}

/** Année seule : la juridiction et l'année doivent figurer à proximité l'une de l'autre dans les sources. */
function yearNearCourt(idx: SourceIndex, court: string, year: string): boolean {
  if (!idx.years.has(year)) return false;
  if (!court) return true;
  // eslint-disable-next-line security/detect-non-literal-regexp
  return new RegExp(`${escapeRe(court)}[\\s\\S]{0,80}${year}`).test(idx.lower);
}

// Abréviations après lesquelles un point ne termine pas la phrase (« art. L. 1234-1 », « C. trav. »).
// Les mots abrégés sont reconnus sans casse ; une lettre seule ne l'est que dans les formes juridiques
// connues : « L. », « R. », « D. » suivis d'un chiffre, « C. » suivi d'un mot en minuscule (« C. trav. »).
// Sinon « le cas A. Pour la clause… » fusionnerait deux phrases.
// « l'art. L. 1235-3 » : l'apostrophe précède aussi l'abréviation.
const ABBREV_WORD = /(?:^|[\s('’])(?:arts?|al|n|nos?|p|cf|ex|trav|civ|soc|crim|com|cass|req|ord|décr|suiv|préc|anc|mod)\.$/iu;
const ABBREV_ARTICLE_LETTER = /(?:^|[\s(])[LRD]\.$/u;
const ABBREV_CODE_LETTER = /(?:^|[\s(])C\.$/u;

function isAbbrevDot(text: string, from: number, at: number): boolean {
  const before = text.slice(Math.max(from, at - 12), at + 1);
  const after = text.slice(at + 1, at + 8);
  return (
    ABBREV_WORD.test(before) ||
    (ABBREV_ARTICLE_LETTER.test(before) && /^\s*\d/u.test(after)) ||
    (ABBREV_CODE_LETTER.test(before) && /^\s*\p{Ll}/u.test(after))
  );
}

/** Phrases de la réponse : coupure sur un saut de ligne, ou sur « . ! ? ; » suivi d'un blanc (hors abréviation). */
function sentenceSpans(text: string): Span[] {
  const spans: Span[] = [];
  let start = 0;
  for (const m of text.matchAll(/\n|[.!?;](?=\s|$)/g)) {
    const at = m.index ?? 0;
    if (m[0] === "." && isAbbrevDot(text, start, at)) continue;
    spans.push({ start, end: at + 1 });
    start = at + 1;
  }
  if (start < text.length) spans.push({ start, end: text.length });
  return spans;
}

/** Propositions : phrases (`sentenceSpans`) coupées aussi à la virgule suivie d'un blanc (« 3,5 » reste entier). */
function clauseSpans(text: string): Span[] {
  const out: Span[] = [];
  for (const sp of sentenceSpans(text)) {
    let start = sp.start;
    for (const m of text.slice(sp.start, sp.end).matchAll(/,(?=\s|$)/g)) {
      const at = sp.start + (m.index ?? 0);
      out.push({ start, end: at + 1 });
      start = at + 1;
    }
    if (start < sp.end) out.push({ start, end: sp.end });
  }
  return out;
}

const SENIORITY_WORD = /(?<![\p{L}])anciennet[ée]s?(?![\p{L}])/iu;
// « 2 mois de présence », « 4 ans de service » : seulement collés à un chiffre (« en présence de », « service de
// paie », « hors service » ne comptent pas).
const PRESENCE_AFTER_FIGURE = /^\s*de\s+(?:pr[ée]sence|service)s?(?![\p{L}])/iu;
const unitOfKey = (k: string) => k.slice(k.lastIndexOf("|") + 1);
const valueOfKey = (k: string) => Number(k.slice(0, k.lastIndexOf("|")));

/** Fourchette d'une phrase : borne basse annoncée, borne haute annoncée, même unité. */
interface RangeClaim {
  low: number;
  high: number;
  unit: string;
}
const NOT_A_RANGE = /(?<![\p{L}])(?:ou|voire)(?![\p{L}])/iu;
const PAIR_JOIN = /^\s*(?:et|à)\s*$/iu;
const PAIR_OPEN = /(?<![\p{L}])(?:entre|de|d['’])\s*$/iu;

/**
 * Fourchettes de la phrase parmi `members` (indices dans `figs`) :
 *  - un seul chiffre à deux nombres reliés par « à », « - » ou « et » (« 3 et 5 mois », « de 3 à 5 mois ») ;
 *    « 3 ou 5 mois » et « 10 jours, voire 20 » ne sont pas des fourchettes ;
 *  - deux chiffres de même unité, « entre 3 mois et 5 mois », « de 3 mois à 5 mois ».
 */
function rangesIn(text: string, members: number[], figs: ReadonlyArray<{ start: number; end: number; text: string; keys: string[] }>): RangeClaim[] {
  const out: RangeClaim[] = [];
  const push = (a: string, b: string) => {
    const unit = unitOfKey(a);
    const low = valueOfKey(a);
    const high = valueOfKey(b);
    if (unit === unitOfKey(b) && Number.isFinite(low) && Number.isFinite(high)) out.push({ low, high, unit });
  };
  for (const i of members) {
    const f = figs[i];
    if (!f) continue;
    if (f.keys.length === 2 && !NOT_A_RANGE.test(f.text)) push(f.keys[0] ?? "", f.keys[1] ?? "");
    const g = figs[i + 1];
    if (g && members.includes(i + 1) && f.keys.length === 1 && g.keys.length === 1 && PAIR_JOIN.test(text.slice(f.end, g.start)) && PAIR_OPEN.test(text.slice(Math.max(0, f.start - 8), f.start))) {
      push(f.keys[0] ?? "", g.keys[0] ?? "");
    }
  }
  return out;
}

/**
 * Une fourchette ancrée sur une ligne de tableau doit en donner le minimum puis le maximum dans son unité
 * (« entre 3 et 5 mois » pour la ligne 3 / 5 ; « entre 5 et 3 mois » : inversion, la ligne ne couvre pas).
 * Une fourchette d'une unité absente de la ligne ne la concerne pas.
 */
function rangeMatchesRow(r: RangeClaim, row: TableRow): boolean {
  const vals = row.cells.filter((c) => unitOfKey(c.key) === r.unit).map((c) => valueOfKey(c.key));
  if (vals.length === 0) return true;
  return r.low === Math.min(...vals) && r.high === Math.max(...vals);
}

// « ancienneté » / « présence », puis au plus 4 mots, puis « de », « d' » ou « : » avant un chiffre. « service »
// ne compte que dans la forme « <chiffre> <unité> de service » (« le service RH versera de 3 à 5 mois » : non).
const LEXICAL_WORD = /(?<![\p{L}])(?:anciennet[ée]|pr[ée]sence)s?(?![\p{L}])/giu;
// Miroir : « 2 mois d'ancienneté », « 2 mois effectifs de présence » (au plus 1 mot entre le chiffre et le mot).
// eslint-disable-next-line security/detect-unsafe-regex
const MIRROR_AFTER = /^\s*(?:[\p{L}'’-]+\s+)?(?:d['’]\s*anciennet[ée]|de\s+(?:pr[ée]sence|service))s?(?![\p{L}])/iu;
// Fourchette après le mot : « de 2 à 3,5 mois », « de trois et cinq », « d'entre 3 et 5 ».
// eslint-disable-next-line security/detect-unsafe-regex
const RANGE_AFTER = /^\s*(?:de\s+|d['’]\s*)(?:entre\s+)?[\p{L}\d,.]+(?:\s+mois)?\s+(?:à|et)\s+[\p{L}\d,.]+/iu;
// eslint-disable-next-line security/detect-unsafe-regex
const LEXICAL_GAP = /^\s*(?:[\p{L}'’-]+\s+){0,4}(?:de\s+|d['’]\s*|:\s*)$/iu;
const SHORT_UNITS = new Set(["mois", "jour", "semaine"]);

const RANGE_TO = /(?<![\p{L}])à(?![\p{L}])/iu;
// « ne va pas de 3 à 5 mois », « n'est jamais de » : la négation garde la règle lexicale (masque).
const NEGATION = /(?<![\p{L}])(?:ne|n['’]|pas|jamais|plus|aucun[e]?)(?![\p{L}])/iu;

/** Le chiffre `i` ouvre « A à B » de même unité : un chiffre à deux nombres, ou deux chiffres reliés par « à ». */
function opensRange(text: string, figs: ReadonlyArray<Span & { keys: string[] }>, i: number, end: number): boolean {
  const f = figs[i];
  if (!f) return false;
  const same = (a: string, b: string) => unitOfKey(a) === unitOfKey(b);
  if (f.keys.length === 2) return same(f.keys[0] ?? "", f.keys[1] ?? "") && RANGE_TO.test(text.slice(f.start, f.end)) && !NOT_A_RANGE.test(text.slice(f.start, f.end));
  const g = figs[i + 1];
  return f.keys.length === 1 && g !== undefined && g.start < end && g.keys.length === 1 && same(f.keys[0] ?? "", g.keys[0] ?? "") && /^\s*à\s*$/iu.test(text.slice(f.end, g.start));
}

export interface SenioritySpan extends Span {
  /** Proposition d'ancienneté sans chiffre, étendue jusqu'à la fin de sa phrase. */
  figureless: boolean;
}

/**
 * Ancienneté donnée en mois, semaines ou jours.
 *  - Règle lexicale stricte : « ancienneté » (« présence », « service »), au plus 4 mots, puis « de », « d' » ou
 *    « : » introduisant un chiffre en mois, semaines ou jours : la phrase entière, même avec des ans ailleurs.
 *  - Propositions d'ancienneté sans aucun chiffre en ans : elles contiennent « ancienneté » (accents, casse,
 *    pluriel) ou un chiffre suivi de « de présence » / « de service ». Sans chiffre, la proposition s'étend
 *    jusqu'à la fin de sa phrase (`figureless`).
 */
export function monthOnlySeniority(text: string, figs: ReadonlyArray<Span & { keys: string[] }>): SenioritySpan[] {
  const sentences = sentenceSpans(text);
  const sentenceAt = (pos: number) => sentences.find((s) => s.start <= pos && pos < s.end);
  const figsIn = (c: Span) => figs.filter((f) => f.start >= c.start && f.start < c.end);
  const out: SenioritySpan[] = [];
  for (const m of text.matchAll(LEXICAL_WORD)) {
    const at = m.index ?? 0;
    const s = sentenceAt(at);
    if (!s) continue;
    const after = at + m[0].length;
    // Exception R1b : « 2 ans d'ancienneté de 2 à 3,5 mois ». L'ancienneté est chiffrée EN ANS juste avant le mot
    // et ce qui suit est une fourchette. Un « de 2 mois » isolé après le mot masque (prudence).
    const yearsBefore = figs.some(
      (f) => f.end <= at && f.start >= s.start && f.keys.some((k) => unitOfKey(k) === "an") && /^\s*(?:de\s+|d['’]\s*)$/iu.test(text.slice(f.end, at)),
    );
    if (yearsBefore && RANGE_AFTER.test(text.slice(after, s.end))) continue;
    const firstAt = figs.findIndex((f) => f.start >= after && f.start < s.end);
    const first = figs[firstAt];
    if (!first || !LEXICAL_GAP.test(text.slice(after, first.start))) continue;
    // Même exception, mots entre deux : « 4 ans d'ancienneté l'indemnité va de 3 à 5 mois ». Le « de » ouvre une
    // fourchette « A à B » de même unité ; la ligne du tableau la vérifie ensuite (`rangeMatchesRow`).
    const gap = text.slice(after, first.start);
    if (yearsBefore && /(?:de\s+|d['’]\s*)$/iu.test(gap) && !NEGATION.test(gap) && opensRange(text, figs, firstAt, s.end)) continue;
    if (first.keys.some((k) => SHORT_UNITS.has(unitOfKey(k)))) out.push({ start: s.start, end: s.end, figureless: false });
  }
  // Règle miroir : un chiffre en mois, semaines ou jours juste avant « d'ancienneté » / « de présence » / « de
  // service » masque la phrase, même avec des ans ailleurs (« 2 mois d'ancienneté dans les 2 ans »).
  for (const f of figs) {
    if (!f.keys.some((k) => SHORT_UNITS.has(unitOfKey(k))) || !MIRROR_AFTER.test(text.slice(f.end, f.end + 60))) continue;
    const s = sentenceAt(f.start);
    if (s) out.push({ start: s.start, end: s.end, figureless: false });
  }
  for (const c of clauseSpans(text)) {
    const inC = figsIn(c);
    const isSeniority =
      SENIORITY_WORD.test(text.slice(c.start, c.end)) || inC.some((f) => PRESENCE_AFTER_FIGURE.test(text.slice(f.end, f.end + 40)));
    if (!isSeniority) continue;
    const figureless = inC.length === 0;
    const span = figureless ? { start: c.start, end: sentenceAt(c.start)?.end ?? c.end } : c;
    const units = figsIn(span).flatMap((f) => f.keys.map(unitOfKey));
    if (units.some((u) => u === "mois" || u === "jour") && !units.includes("an")) out.push({ ...span, figureless });
  }
  return out;
}

export interface CitationEntry extends Span {
  item: CitationItem;
}

/** Tous les éléments du texte (avec leur position), triés, chacun avec son statut. */
export function analyzeCitations(raw: string, idx: SourceIndex): CitationEntry[] {
  const text = norm(raw);
  const juris = jurisprudence(text);
  const taken: Span[] = juris.map((j) => ({ start: j.start, end: j.end }));
  const entries: CitationEntry[] = [];

  for (const j of juris) {
    const ok =
      j.pourvois.every((p) => idx.pourvois.has(p)) &&
      j.dates.every((d) => idx.dates.has(d)) &&
      j.years.every((y) => yearNearCourt(idx, j.court, y)) &&
      j.names.every((n) => nameInSources(idx.raw, n));
    entries.push({
      start: j.start,
      end: j.end,
      item: { kind: "jurisprudence", element: j.text, normalized: j.text.toLowerCase(), status: ok ? "vérifié" : "bloqué" },
    });
  }

  const articles: Array<Span & { key: string; text: string }> = [];
  for (const m of text.matchAll(ART_LETTER)) {
    const start = m.index ?? 0;
    articles.push({ start, end: start + m[0].length, key: articleKey(m), text: m[0].trim() });
  }
  for (const m of text.matchAll(ART_NUM_RESPONSE)) {
    const start = m.index ?? 0;
    articles.push({ start, end: start + m[0].length, key: `art.${m[1]}`, text: m[0].trim() });
  }
  articles.sort((a, b) => a.start - b.start);
  for (const a of articles) {
    if (inAny(a, taken)) continue;
    taken.push(a);
    entries.push({
      start: a.start,
      end: a.end,
      item: { kind: "article", element: a.text, normalized: a.key, status: idx.articles.has(a.key) ? "vérifié" : "non_vérifié" },
    });
  }

  // Chiffre absent des sources libres : prouvé seulement par un article lu ET cité dans la même phrase.
  // Limite assumée : la portée est la phrase. Un chiffre juste, dans une phrase qui ne cite pas l'article
  // lu (« Ce préavis est de deux mois. » après la phrase qui le cite), reste masqué ; une phrase qui cite
  // deux articles dont l'un a été lu accepte les chiffres de celui-ci. Le découpage (sentenceSpans) peut se
  // tromper sur une abréviation inconnue : il coupe alors trop, ce qui masque, jamais l'inverse.
  const sentences = idx.scopedFigures.size > 0 ? sentenceSpans(text) : [];
  const sentenceOf = (f: Span) => sentences.find((x) => x.start <= f.start && f.start < x.end);
  const citedIn = (s: Span) => articles.filter((a) => a.start >= s.start && a.start < s.end);
  const scopedOk = (f: Span & { keys: string[] }): boolean => {
    const s = sentenceOf(f);
    if (!s) return false;
    return citedIn(s).some((a) => {
      const proven = idx.scopedFigures.get(a.key);
      return proven !== undefined && f.keys.every((k) => proven.has(k));
    });
  };
  const figs = figures(text).filter((f) => !inAny(f, taken));
  const okFig = figs.map((f) => f.keys.every((k) => idx.figures.has(k)) || scopedOk(f));

  // Lignes de tableau : dans une phrase qui cite l'article lu, les chiffres non prouvés autrement ne sont
  // acceptés que si UNE SEULE ligne les couvre tous, avec leurs ancres. Tout ou rien, sans comptage : une
  // redite ne fait pas gagner une ligne ; deux lignes citées dans une même phrase masquent, jamais l'inverse.
  //  - Ancres de la phrase : ses chiffres déjà prouvés dont l'unité est celle d'une colonne (« 4 ans » de la
  //    question ancre la ligne de l'ancienneté 4 : « 3 et 11 mois pour 4 ans » reste masqué).
  //  - Ancres hors de la phrase : les chiffres du même paragraphe, ceux de la question cités partout dans la
  //    réponse, et les chiffres de la question elle-même, d'une unité de colonne que la phrase n'exprime pas elle-même (« Votre client a 4 ans. L'article
  //    L. 1235-3 prévoit un maximum de 11 mois. » : 11 doit être sur la ligne des 4 ans). Une phrase qui donne sa
  //    propre ancienneté (« pour 9 ans, 3 à 11 mois ») n'hérite pas de celle du paragraphe.
  //  - Unité par colonne : la clé d'un chiffre (`N|unité`) doit être celle d'une cellule de la ligne, dont
  //    l'unité vient de l'en-tête « (en … ) ».
  //  - Unité de l'ancienneté, par proposition (`monthOnlySeniority`) : une proposition d'ancienneté qui ne donne
  //    qu'une durée en mois ou en jours, sans ans, fait masquer sa phrase (« pour une ancienneté de 2 mois, de 2
  //    à 3,5 mois »). Règle lexicale stricte : « ancienneté de N mois » (« présence », « service », au plus 4 mots
  //    puis « de », « d' » ou « : ») masque la phrase même avec des ans ailleurs (« 2 mois dans les 2 ans ») ;
  //    miroir : « 2 mois d'ancienneté » (« de présence », « de service », 1 mot entre au plus) aussi. Exception :
  //    « 2 ans d'ancienneté de 2 à 3,5 mois » (ans juste avant le mot, fourchette après), y compris avec des
  //    mots entre deux (« 4 ans d'ancienneté l'indemnité va de 3 à 5 mois » : « de » puis « A à B »). Une
  //    proposition d'ancienneté sans chiffre s'étend jusqu'à la fin de sa phrase, et ne bloque pas quand une ancre
  //    en ans vient de la question ou du paragraphe (« compte tenu de l'ancienneté » après « 4 ans » dans la
  //    question) : l'ancrage par ligne reste exigé. Même test sur la question : en mois ou en jours, elle ne
  //    fournit aucune ancre, et une phrase sans ancienneté en ans est masquée.
  //  - Fourchette (`rangesIn`) : « entre A et B », « de A à B » (un chiffre ou deux) doit donner le minimum
  //    puis le maximum de la ligne dans son unité (`rangeMatchesRow`) ; « entre 5 et 3 mois » pour 4 ans masque.
  // Limites assumées : hors fourchette, la colonne minimum/maximum n'est PAS vérifiée. Une borne nommée seule
  // dans la mauvaise colonne (« un minimum de 5 mois » pour 4 ans, alors que 5 est le maximum) passe en clair :
  // le chiffre est vrai et sur la bonne ligne, c'est une erreur de raisonnement, pas une invention. « 2 ans et 2 mois
  // d'ancienneté » est masqué par prudence (règle miroir : « 2 mois d'ancienneté »). « 2 mois, compte tenu de l'ancienneté, et 3,5 mois » est masqué à tort. Une
  // ancienneté en mois sans le mot « ancienneté » (« pour 2 mois, de 2 à 3,5 mois ») n'est pas reconnue. Un chiffre
  // d'unité de colonne cité ailleurs dans le paragraphe, même sans rapport, peut faire masquer la phrase.
  if (idx.scopedRows.size > 0) {
    const unitOf = unitOfKey;
    const paragraphs: Span[] = [];
    let pStart = 0;
    for (const m of text.matchAll(/\n[^\S\n]*\n/g)) {
      paragraphs.push({ start: pStart, end: m.index ?? 0 });
      pStart = (m.index ?? 0) + m[0].length;
    }
    paragraphs.push({ start: pStart, end: text.length });
    const paragraphOf = (f: Span) => paragraphs.find((x) => x.start <= f.start && f.start <= x.end);
    // Test d'unité par proposition : une proposition d'ancienneté en mois ou en jours, sans ans, fait masquer
    // sa phrase (aucune preuve par ligne).
    // Une proposition d'ancienneté SANS chiffre ne bloque pas quand une ancre en ans vient de la question ou du
    // paragraphe : le contrôle d'ancrage par ligne s'applique alors seul.
    const questionYears = !idx.questionMonthOnly && [...idx.questionFigures].some((k) => unitOf(k) === "an");
    const paragraphYears = (sp: Span) => {
      const p = paragraphOf(sp);
      return p !== undefined && figs.some((f) => paragraphOf(f) === p && f.keys.some((k) => unitOf(k) === "an"));
    };
    const blocked = new Set<Span>();
    for (const span of monthOnlySeniority(text, figs)) {
      if (span.figureless && (questionYears || paragraphYears(span))) continue;
      for (const sp of sentences) if (sp.start < span.end && span.start < sp.end) blocked.add(sp);
    }
    const fits = (row: TableRow, i: number): boolean => (figs[i]?.keys ?? []).every((k) => row.cells.some((c) => c.key === k));
    const bySentence = new Map<Span, number[]>();
    figs.forEach((f, i) => {
      const s = sentenceOf(f);
      if (!s) return;
      bySentence.set(s, [...(bySentence.get(s) ?? []), i]);
    });
    for (const [s, members] of bySentence) {
      const pending = members.filter((i) => !okFig[i]);
      if (pending.length === 0 || blocked.has(s)) continue;
      // Question en mois ou en jours : pas d'ancre de question ; la phrase doit donner son ancienneté en ans.
      if (idx.questionMonthOnly && !members.some((i) => (figs[i]?.keys ?? []).some((k) => unitOfKey(k) === "an"))) continue;
      const rows = citedIn(s).flatMap((a) => idx.scopedRows.get(a.key) ?? []);
      if (rows.length === 0) continue;
      const rowUnits = new Set(rows.flatMap((r) => r.cells.map((c) => unitOf(c.key))));
      const inRowUnit = (i: number) => (figs[i]?.keys ?? []).some((k) => rowUnits.has(unitOf(k)));
      const ownUnits = new Set(members.flatMap((i) => (figs[i]?.keys ?? []).map(unitOf)));
      const para = paragraphOf(figs[members[0] ?? 0] ?? s);
      const outside = figs.flatMap((f, j) => {
        if (members.includes(j) || !inRowUnit(j) || f.keys.some((k) => ownUnits.has(unitOf(k)))) return [];
        const samePara = para !== undefined && paragraphOf(f) === para;
        const fromQuestion = !idx.questionMonthOnly && f.keys.every((k) => idx.questionFigures.has(k));
        return samePara || fromQuestion ? [j] : [];
      });
      const needed = [...pending, ...members.filter((i) => okFig[i] && inRowUnit(i)), ...outside];
      // Chiffres de la question, même absents de la réponse (« mon client a 4 ans ») : ancres aussi.
      const asked = idx.questionMonthOnly ? [] : [...idx.questionFigures].filter((k) => rowUnits.has(unitOf(k)) && !ownUnits.has(unitOf(k)));
      const spans = rangesIn(text, members, figs);
      const covers = (row: TableRow) =>
        needed.every((i) => fits(row, i)) &&
        asked.every((k) => row.cells.some((c) => c.key === k)) &&
        spans.every((r) => rangeMatchesRow(r, row));
      if (rows.some(covers)) for (const i of pending) okFig[i] = true;
    }
  }

  figs.forEach((f, i) => {
    const ok = okFig[i] ?? false;
    entries.push({
      start: f.start,
      end: f.end,
      item: { kind: "chiffre", element: f.text, normalized: f.keys.join("+"), status: ok ? "vérifié" : "non_vérifié" },
    });
  });
  return entries.sort((a, b) => a.start - b.start);
}

/**
 * Vérifie les citations de `answer` contre `sources` (textes bruts des résultats d'outils du
 * tour) et la `question` de l'avocat (ses propres chiffres ne sont pas des citations du modèle).
 */
export function checkCitations(answer: string, sources: readonly string[], question = ""): CitationCheck {
  const idx = buildSourceIndex(sources, question);
  const items: CitationItem[] = [];
  const seen = new Set<string>();
  for (const e of analyzeCitations(answer, idx)) {
    const key = `${e.item.kind}:${e.item.normalized}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(e.item);
  }
  return { items, hasIssues: items.some((i) => i.status !== "vérifié") };
}

export type MaskedCounts = Record<CitationKind, number>;

export function emptyMaskedCounts(): MaskedCounts {
  return { article: 0, chiffre: 0, jurisprudence: 0 };
}

/** Remplace par CITATION_MASK chaque élément non vérifié ou bloqué ; compte par nature. */
export function maskCitations(raw: string, idx: SourceIndex): { text: string; masked: MaskedCounts } {
  const text = norm(raw);
  const masked = emptyMaskedCounts();
  let out = "";
  let cursor = 0;
  for (const e of analyzeCitations(raw, idx)) {
    if (e.item.status === "vérifié" || e.start < cursor) continue;
    out += raw.slice(cursor, e.start) + CITATION_MASK;
    cursor = e.end;
    masked[e.item.kind] += 1;
  }
  // `norm` conserve la longueur : les positions valent aussi pour le texte d'origine.
  return { text: out + raw.slice(cursor, text.length), masked };
}

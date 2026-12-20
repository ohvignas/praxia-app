/**
 * Extraction des éléments citables d'un texte (module pur, sans I/O) : (a) références d'articles,
 * (b) taux, durées et fractions chiffrés, (c) jurisprudence. La vérification contre les sources
 * et le masquage vivent dans citation-guard.ts. Aucune règle de droit n'est codée ici.
 */

export type CitationKind = "article" | "chiffre" | "jurisprudence";
export type CitationStatus = "vérifié" | "non_vérifié" | "bloqué";

export interface CitationItem {
  kind: CitationKind;
  /** Texte tel qu'écrit dans la réponse (interne : jamais enregistré ni renvoyé au renderer). */
  element: string;
  /** Forme normalisée (clé de comparaison). */
  normalized: string;
  status: CitationStatus;
}

export interface CitationCheck {
  items: CitationItem[];
  /** Vrai si au moins un élément est `non_vérifié` ou `bloqué`. */
  hasIssues: boolean;
}

// ---------- Nombres en lettres ----------
const WORD_VALUES: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10,
  onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, trente: 30,
  quarante: 40, cinquante: 50, soixante: 60,
};
const WORD_TOKENS = [...Object.keys(WORD_VALUES), "vingts", "cent", "cents"].sort((a, b) => b.length - a.length).join("|");
const TENS = "vingt|trente|quarante|cinquante|soixante";
// « vingt et un », « soixante-et-onze » ; sinon mots reliés par des tirets (« vingt-cinq », « dix-sept »,
// « quatre-vingt-dix »). Un « et » entre deux nombres n'est PAS une liaison (« deux et trois mois »).
const WORD_NUMBER = `(?:(?:${TENS})(?:\\s+et\\s+|-et-)(?:un|une|onze)|(?:${WORD_TOKENS})(?:-(?:${WORD_TOKENS}))*)`;

function parseWordNumber(raw: string): number {
  const tokens = raw.toLowerCase().split(/-|\s+et\s+|\s+/).filter((t) => t !== "et" && t !== "");
  let total = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = (tokens[i] ?? "").replace(/^(vingt|cent)s$/, "$1");
    if (t === "quatre" && tokens[i + 1]?.startsWith("vingt")) {
      total += 80;
      i += 1;
    } else if (t === "cent") total = (total || 1) * 100;
    else total += WORD_VALUES[t] ?? 0;
  }
  return total;
}

const MONTHS: Record<string, string> = {
  janv: "01", févr: "02", fevr: "02", mars: "03", avr: "04", mai: "05", juin: "06", juil: "07",
  août: "08", aout: "08", sept: "09", oct: "10", nov: "11", déc: "12", dec: "12",
};

/** Espaces insécables et tirets typographiques ramenés à l'ASCII (1 caractère -> 1 caractère). */
export function norm(s: string): string {
  return s.replace(/[^\S\n\r]/gu, " ").replace(/\p{Pd}/gu, "-");
}

export interface Span {
  start: number;
  end: number;
}
const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;
export const inAny = (s: Span, list: Span[]) => list.some((o) => overlaps(s, o));

// ---------- Articles ----------
// Bornes fixes partout : retour arrière limité.
// Nom du code, masqué avec l'article : « du Code civil », « du Code du travail », « du CPC ».
const CODE_NAME =
  "(?:code\\b(?:\\s+(?:civil|pénal|penal|rural|du\\s+travail|de\\s+commerce|de\\s+procédure\\s+(?:civile|pénale)|de\\s+la\\s+\\p{L}+(?:\\s+\\p{L}+)?|de\\s+l['’]\\p{L}+|général\\s+des\\s+impôts|monétaire\\s+et\\s+financier))?|CPC\\b|CPP\\b|CGI\\b|CSS\\b|CC\\b)";
const CODE_TAIL = `(?:\\s+(?:du|de\\s+la)\\s+${CODE_NAME})?`;
 
export const ART_LETTER = new RegExp(
  `(?:(?:articles?|art\\.?)\\s*([LRDlrd])|(?<![\\p{L}\\d])([LRD]))\\.?\\s?(\\d{3,4})\\s?-\\s?(\\d{1,3}(?:-\\d{1,3}){0,2})(?!\\d)${CODE_TAIL}`,
  "giu",
);
 
export const ART_NUM_RESPONSE = new RegExp(
  `(?:articles?|art\\.)\\s*(\\d{1,4}(?:-\\d{1,3})?)\\s+(?:du|de\\s+la)\\s+${CODE_NAME}`,
  "giu",
);
// eslint-disable-next-line security/detect-unsafe-regex
export const ART_NUM_SOURCE = /(?:articles?|art\.)\s*(\d{1,4}(?:-\d{1,3})?)(?!\d)/giu;

export function articleKey(m: RegExpMatchArray): string {
  const letter = (m[1] ?? m[2] ?? "").toUpperCase();
  return `${letter}${m[3]}-${m[4]}`;
}

// ---------- Chiffres ----------
// Nombres avec groupes de milliers (« 3 864 », « 1 000 000 ») avant les nombres simples.
const NUM = `(?:\\d{1,3}(?: \\d{3})+(?:,\\d+)?|\\d+(?:[.,]\\d+)?|${WORD_NUMBER})`;
const UNIT = "(%|pour\\s?cent|€|euros?|mois|jours?|semaines?|années?|ans?|heures?|h(?![\\p{L}\\d])|trimestres?)(?![\\p{L}])";
const QUAL = "(?:\\s+(?:ouvrables?|ouvrés?|calendaires?|francs?))?";
// eslint-disable-next-line security/detect-non-literal-regexp
const FIGURE = new RegExp(`(?<![\\p{L}\\d\\-])(${NUM})(?:\\s*(?:à|-|et|ou)\\s*(${NUM}))?\\s*${UNIT}${QUAL}`, "giu");
// Fractions chiffrées : « 1/4 de mois », « 1/10e » (une date « 12/03/2020 » n'en est pas une).
const FRACTION_DIGITS = /(?<![\p{L}\d/])(\d{1,2})\s*\/\s*(\d{1,3})(?:\s*(?:e|ème|eme)(?![\p{L}])|(?=\s+(?:de|du|d['’])))(?![\d/])/giu;
// « un tiers de », « trois quarts du », « la moitié de ».
const FRACTION_WORDS =
  /(?<![\p{L}])(?:(un|une|deux|trois)\s+(tiers|quarts?|dixièmes?|cinquièmes?)|la\s+(moitié))(?=\s+(?:de|du|d['’]))/giu;
const FRACTION_DENOM: Record<string, string> = { tiers: "3", quart: "4", dixième: "10", cinquième: "5" };

function baseUnit(u: string): string {
  const l = u.toLowerCase();
  if (l === "%" || l.startsWith("pour")) return "%";
  if (l.startsWith("jour")) return "jour";
  if (l.startsWith("semaine")) return "semaine";
  if (l === "h" || l.startsWith("heure")) return "heure";
  if (l === "€" || l.startsWith("euro")) return "eur";
  if (l.startsWith("trimestre")) return "trimestre";
  if (l.startsWith("an")) return "an";
  return "mois";
}
function numValue(raw: string): string {
  // Nombres normalisés : « 3 864,00 » = « 3864 », « 12,50 » = « 12,5 ».
  return /^\d/.test(raw) ? String(Number(raw.replace(/ /g, "").replace(",", "."))) : String(parseWordNumber(raw));
}
// « 10 jours, voire 20 » : le second nombre, sans unité, reprend celle du premier.
// eslint-disable-next-line security/detect-non-literal-regexp
const VOIRE = new RegExp(`^\\s*,?\\s*(?:voire(?:\\s+même)?|ou\\s+même)\\s+(${NUM})(?![\\p{L}\\d%€])`, "iu");

export interface FigureHit extends Span {
  text: string;
  keys: string[];
}
export function figures(text: string): FigureHit[] {
  const out: FigureHit[] = [];
  for (const m of text.matchAll(FIGURE)) {
    const unit = baseUnit(m[3] ?? "");
    const first = (m[1] ?? "").toLowerCase();
    const start = m.index ?? 0;
    // « un jour » : tournure courante ; « à 14 heures » : heure du jour, pas une durée.
    if ((first === "un" || first === "une") && unit === "jour" && m[0].split(/\s+/).length <= 2 && !m[2]) continue;
    if (unit === "heure" && /(?:à|vers|dès)\s$/i.test(text.slice(Math.max(0, start - 5), start))) continue;
    const nums = [numValue(m[1] ?? "")];
    if (m[2]) nums.push(numValue(m[2]));
    let end = start + m[0].length;
    const more = VOIRE.exec(text.slice(end, end + 40));
    if (more) {
      nums.push(numValue(more[1] ?? ""));
      end += more[0].length;
    }
    out.push({ start, end, text: text.slice(start, end).trim(), keys: nums.map((n) => `${n}|${unit}`) });
  }
  for (const m of text.matchAll(FRACTION_DIGITS)) {
    const start = m.index ?? 0;
    out.push({ start, end: start + m[0].length, text: m[0].trim(), keys: [`frac|${m[1]}/${m[2]}`] });
  }
  for (const m of text.matchAll(FRACTION_WORDS)) {
    const start = m.index ?? 0;
    const key = m[3]
      ? "frac|1/2"
      : `frac|${parseWordNumber(m[1] ?? "")}/${FRACTION_DENOM[(m[2] ?? "").toLowerCase().replace(/s$/, "")] ?? "?"}`;
    out.push({ start, end: start + m[0].length, text: m[0].trim(), keys: [key] });
  }
  return out.sort((a, b) => a.start - b.start);
}

// ---------- Tableaux linéarisés ----------
// Une ligne de tableau LEGI = une phrase « En-tête A : valeur ; En-tête B : valeur. ». L'unité est dans
// l'en-tête (« Indemnité minimale (en mois de salaire brut) : 3 ») : la valeur nue prend l'unité de son
// en-tête si celui-ci en porte une seule, et seulement sous la forme explicite « (en <unité> …) ». Un nom
// commun de l'en-tête (« Majoration des heures supplémentaires : 25 ») n'est pas une unité.
const LABEL_UNIT_GROUP = /\(\s*en\s+([^()]*)\)/giu;
const LABEL_UNIT = new RegExp(`(?<![\\p{L}])${UNIT}`, "giu");

function labelUnits(label: string): Set<string> {
  const units = new Set<string>();
  for (const g of label.matchAll(LABEL_UNIT_GROUP)) {
    for (const u of (g[1] ?? "").matchAll(LABEL_UNIT)) units.add(baseUnit(u[1] ?? ""));
  }
  return units;
}
const SEGMENT = /^(\S.*?)\s:\s*(\S.*)$/su;
// Bornes fixes (valeur d'une cellule, ancrée) : retour arrière limité.
// eslint-disable-next-line security/detect-unsafe-regex
const BARE_NUM = /^(\d{1,3}(?: \d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)$/u;

export interface TableCell {
  /** Clé de chiffre `N|unité` (unité tirée de l'en-tête « (en … ) »). */
  key: string;
}
export interface TableRow {
  cells: TableCell[];
}

/**
 * Lignes de tableau du texte : pour chaque ligne, ses cellules chiffrées (clé `N|unité`).
 * Une phrase n'est une ligne que si TOUS ses segments (séparés par « ; ») ont la forme « libellé : valeur »
 * et qu'au moins deux valeurs sont des nombres : la prose (« le délai (en mois) : 3 est… ») n'en est pas une.
 * Un libellé répété ouvre une nouvelle ligne (deux lignes collées faute de point ne se mélangent pas).
 * En-tête sans unité, ou à plusieurs unités (« en jours par mois ») : la valeur nue ne prouve rien.
 */
export function tableRows(text: string): TableRow[] {
  const rows: TableRow[] = [];
  for (const chunk of text.split(/\n|\.(?=\s|$)/u)) {
    if (!chunk.includes(";")) continue;
    const parts = chunk
      .split(";")
      .map((p) => p.trim())
      .filter((p) => p !== "");
    const segs: Array<{ label: string; value: string }> = [];
    for (const p of parts) {
      const m = SEGMENT.exec(p);
      if (!m) break;
      segs.push({ label: (m[1] ?? "").trim().toLowerCase(), value: (m[2] ?? "").trim() });
    }
    if (segs.length !== parts.length) continue;
    let group: Array<{ label: string; value: string }> = [];
    const flush = () => {
            const cells: TableCell[] = [];
      let numeric = 0;
      group.forEach(({ label, value }) => {
        const explicit = figures(value);
        if (explicit.length > 0) {
          numeric += 1;
          for (const f of explicit) for (const key of f.keys) cells.push({ key });
          return;
        }
        const n = BARE_NUM.exec(value);
        if (!n) return;
        numeric += 1;
        const units = labelUnits(label);
        if (units.size === 1) cells.push({ key: `${numValue(n[1] ?? "")}|${[...units][0]}` });
      });
      if (numeric >= 2 && cells.length > 0) rows.push({ cells });
      group = [];
    };
    for (const seg of segs) {
      if (group.some((g) => g.label === seg.label)) flush();
      group.push(seg);
    }
    flush();
  }
  return rows;
}

// ---------- Jurisprudence ----------
const MONTH_ALT = "janv|févr|fevr|mars|avr|mai|juin|juil|août|aout|sept|oct|nov|déc|dec";
const DATE_TXT_SRC = `(\\d{1,2})(?:er)?\\s+(${MONTH_ALT})\\p{L}*\\.?\\s+(\\d{4})`;
const DATE_TXT = new RegExp(DATE_TXT_SRC, "giu");
const DATE_NUM = /(\d{1,2})[/.](\d{1,2})[/.](\d{4})/g;
const DATE_ISO = /(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?!\d)/g;
// Une date quelconque en tête de chaîne (rattachement à « arrêt du … »).
const DATE_ANY_START = new RegExp(`^(?:${DATE_TXT_SRC}|\\d{1,2}[/.]\\d{1,2}[/.]\\d{4}|\\d{4}-\\d{2}-\\d{2})`, "iu");
// eslint-disable-next-line security/detect-unsafe-regex
const POURVOI = /(?:pourvoi\s+)?(?:n°|no\s)?\s*(\d{2}-\d{2}\.\d{3})/giu;
export const YEAR = /(?<![\d\-.,/])((?:19|20)\d{2})(?![\d])/g;
const COURT_SUB = "(?:[Ss]oc|[Cc]iv|[Cc]om|[Cc]rim|[Rr]eq|[Aa]ss|[Cc]h|[Pp]lén|[Mm]ixte|[123](?:re|e|ère|ème)?(?!\\d))";
const COURT = new RegExp(
  `\\bCass\\.?(?![\\p{L}])(?:[\\s,]*${COURT_SUB}\\.?)*` +
    `|(?<![\\p{L}])(?:Soc|Civ|Crim|Com|Req)\\.(?:\\s*[123](?:re|e|ère|ème)?\\.?)?` +
    "|Ass\\.\\s*plén\\.|Ch\\.\\s*mixte|Cour\\s+de\\s+cassation|Conseil\\s+d['’]\\s?[ÉE]tat|Conseil\\s+constitutionnel" +
    "|\\bCJUE\\b|\\bCEDH\\b|Cour\\s+d['’]appel\\s+de\\s+\\p{L}+|\\bCA\\s+[A-ZÉ]\\p{L}+|\\bCE\\b|\\bCC\\b",
  "gu",
);
// « arrêt Constant », « arret Dupont c/ Martin » (nom propre d'au moins 2 lettres, capitalisé).
// eslint-disable-next-line security/detect-unsafe-regex
const CASE_NAME = /[Aa]rr[eê]ts?\s+(?:de\s+principe\s+|dit\s+)?([A-ZÉÈ][\p{L}'’-]*(?:\s+(?:c\/|contre|et)\s+[A-ZÉÈ][\p{L}-]+)?)/gu;
// « un arrêt du 12 mars 2020 », « l'arrêt rendu le 12/03/2020 ».
// eslint-disable-next-line security/detect-unsafe-regex
const ARRET_DATE = /[Aa]rr[eê]ts?\s+(?:(?:de\s+principe|rendu|prononcé)\s+)?(?:du|le)\s+(?=\d)/gu;
const NAME_STOP = new Set([
  "le", "la", "les", "cet", "cette", "ces", "de", "du", "des", "un", "une", "au", "aux", "en", "il", "ne",
  "qui", "que", "sur", "dans", "est", "récent", "rendu", "précité",
]);

/** Dates du texte, avec leur position et leur clé AAAA-MM-JJ. */
function dateHits(text: string): Array<Span & { key: string }> {
  const out: Array<Span & { key: string }> = [];
  const at = (m: RegExpMatchArray, key: string) => {
    const start = m.index ?? 0;
    out.push({ start, end: start + m[0].length, key });
  };
  for (const m of text.matchAll(DATE_TXT)) {
    const mm = MONTHS[(m[2] ?? "").toLowerCase()];
    if (mm) at(m, `${m[3]}-${mm}-${String(m[1]).padStart(2, "0")}`);
  }
  for (const m of text.matchAll(DATE_NUM)) at(m, `${m[3]}-${String(m[2]).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`);
  for (const m of text.matchAll(DATE_ISO)) at(m, `${m[1]}-${m[2]}-${m[3]}`);
  return out;
}

export function dateKeys(text: string): string[] {
  return dateHits(text).map((d) => d.key);
}

export interface KeyedSpan extends Span {
  /** Clés comparables à celles d'un SourceIndex, préfixées par leur nature (art:, fig:, pv:, date:, year:). */
  keys: string[];
}

/** Tous les éléments indexables d'un texte (articles, chiffres, pourvois, dates, années), avec leur position. */
export function keyedSpans(text: string): KeyedSpan[] {
  const out: KeyedSpan[] = [];
  const add = (start: number, len: number, keys: string[]) => out.push({ start, end: start + len, keys });
  for (const m of text.matchAll(ART_LETTER)) add(m.index ?? 0, m[0].length, [`art:${articleKey(m)}`]);
  for (const m of text.matchAll(ART_NUM_SOURCE)) add(m.index ?? 0, m[0].length, [`art:art.${m[1]}`]);
  for (const f of figures(text)) add(f.start, f.end - f.start, f.keys.map((k) => `fig:${k}`));
  for (const m of text.matchAll(POURVOI)) add(m.index ?? 0, m[0].length, [`pv:${m[1] ?? ""}`]);
  for (const d of dateHits(text)) add(d.start, d.end - d.start, [`date:${d.key}`]);
  for (const m of text.matchAll(YEAR)) add(m.index ?? 0, m[0].length, [`year:${m[1] ?? ""}`]);
  return out;
}
export const pourvoiKeys = (text: string) => [...text.matchAll(POURVOI)].map((m) => m[1] ?? "");

export interface JurisHit extends Span {
  text: string;
  pourvois: string[];
  dates: string[];
  years: string[];
  names: string[];
  /** Premier mot de la juridiction (minuscules, lettres seules), ou "". */
  court: string;
}

export function jurisprudence(text: string): JurisHit[] {
  const spans: Array<Span & { name?: string }> = [];
  for (const c of text.matchAll(COURT)) {
    const cEnd = (c.index ?? 0) + c[0].length;
    let win = text.slice(cEnd, cEnd + 80);
    const cut = win.search(/\n|[.;!?]\s+[A-ZÉÈÀ]/);
    if (cut !== -1) win = win.slice(0, cut + 1);
    let last = -1;
    let first = -1;
    for (const re of [DATE_TXT, DATE_NUM, DATE_ISO, POURVOI, YEAR]) {
      for (const k of win.matchAll(re)) {
        const s = k.index ?? 0;
        first = first === -1 ? s : Math.min(first, s);
        last = Math.max(last, s + k[0].length);
      }
    }
    if (first === -1 || first > 40) continue;
    spans.push({ start: c.index ?? 0, end: cEnd + last });
  }
  for (const n of text.matchAll(CASE_NAME)) {
    const name = (n[1] ?? "").split(/\s+/)[0] ?? "";
    if (NAME_STOP.has(name.toLowerCase())) continue;
    const start = n.index ?? 0;
    let end = start + n[0].length;
    // eslint-disable-next-line security/detect-unsafe-regex
    const ext = /^[\s,(]*(?:du\s+)?(?=\d)/u.exec(text.slice(end, end + 12));
    const d = DATE_ANY_START.exec(text.slice(end + (ext?.[0].length ?? 0), end + 40));
    if (ext && d) end += ext[0].length + d[0].length;
    else {
      // « arrêt Constant 1980 » : l'année collée au nom fait partie de la mention.
      // eslint-disable-next-line security/detect-unsafe-regex
      const y = /^[\s,(]*(?:de\s+|en\s+)?(?:19|20)\d{2}(?!\d)/u.exec(text.slice(end, end + 16));
      if (y) end += y[0].length;
    }
    spans.push({ start, end, name: n[1] ?? "" });
  }
  for (const a of text.matchAll(ARRET_DATE)) {
    const dStart = (a.index ?? 0) + a[0].length;
    const d = DATE_ANY_START.exec(text.slice(dStart, dStart + 40));
    if (d) spans.push({ start: a.index ?? 0, end: dStart + d[0].length });
  }
  // Numéro de pourvoi seul (sans juridiction) : toujours de la jurisprudence.
  for (const p of text.matchAll(POURVOI)) {
    const start = p.index ?? 0;
    spans.push({ start, end: start + p[0].length });
  }
  spans.sort((a, b) => a.start - b.start);
  const merged: Array<Span & { names: string[] }> = [];
  for (const s of spans) {
    const prev = merged[merged.length - 1];
    const gap = prev ? text.slice(prev.end, s.start) : "";
    // Fusion des mentions qui se chevauchent ou se suivent (« arrêt Constant, Cass. soc. 22 avr. 1980 »).
    if (prev && (s.start <= prev.end || (gap.length <= 12 && /^[\s,;(-]*(?:du|le|en|rendu le)?[\s,;(-]*$/.test(gap)))) {
      prev.end = Math.max(prev.end, s.end);
      if (s.name) prev.names.push(s.name);
    } else {
      merged.push({ start: s.start, end: s.end, names: s.name ? [s.name] : [] });
    }
  }
  return merged.map((m) => {
    const t = text.slice(m.start, m.end);
    const dates = dateKeys(t);
    return {
      start: m.start,
      end: m.end,
      text: t.replace(/[\s,;(]+$/, "").trim(),
      pourvois: pourvoiKeys(t),
      dates,
      years: dates.length === 0 ? [...t.matchAll(YEAR)].map((y) => y[1] ?? "") : [],
      names: m.names.map((n) => n.toLowerCase()),
      court: /^[\p{L}]+/u.exec(t.trim())?.[0].toLowerCase() ?? "",
    };
  });
}

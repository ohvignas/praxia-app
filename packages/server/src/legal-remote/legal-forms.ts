// Formes sociales et types de contrat de travail que GLiNER prend pour des organisations (« sas » 0,76) : retirés,
// « différence entre une SAS et une SARL » perd son sens. Liste FERMÉE de mots qui n'identifient personne.
// Ce module ne retire aucune détection : il dit seulement quelles positions de la question peuvent rester. Par
// construction, rien d'autre qu'un mot de la liste (ou l'article et le connecteur d'une énumération faite seulement
// de ces mots) n'est jamais gardé. Au moindre doute : aucune position.

/** La liste, en entier. Pluriel en « s » admis, sauf pour « SA » et « SAS » (« sass » n'est pas un mot de la liste). */
export const LEGAL_FORM_WORDS = ["SA", "SAS", "SASU", "SARL", "EURL", "EIRL", "SCI", "SNC", "SELARL", "CDI", "CDD"] as const;
/** Formes développées, avec ou sans accents, au singulier ou au pluriel. */
const LONG_FORMS = [
  "soci[ée]t[ée]s? (?:anonymes?|civiles? immobili[èe]res?|en nom collectif|[àa] responsabilit[ée] limit[ée]e)",
  "soci[ée]t[ée]s? par actions? simplifi[ée]es?(?: unipersonnelles?)?",
  "contrats? (?:de travail )?[àa] dur[ée]e (?:in)?d[ée]termin[ée]e",
];
const SHORT = LEGAL_FORM_WORDS.map((w) => (w === "SA" || w === "SAS" ? w : `${w}s?`)).join("|");
const WORD = `(?:${[...LONG_FORMS, SHORT].join("|")})`;

export interface TextSpan {
  start: number;
  end: number;
}
interface Found extends TextSpan {
  word: string;
}

/** Portée de la lecture autour d'un mot. */
const REACH = 48;
/* eslint-disable security/detect-non-literal-regexp -- sources constantes ; textes bornés à REACH hors WORD_RE, sans répétition imbriquée */
const WORD_RE = new RegExp(String.raw`(?<![\p{L}\p{M}\d_@.&-])${WORD}(?![\p{L}\p{M}\d_@&'’-]|\.\p{L})`, "giu");
/** Ce qui suit désigne un nom : « la SAS Martin », « la sas sas », « la SAS & Fils », « la SAS « Tilleul » ». */
const NAME_AFTER = new RegExp(String.raw`^[^\S\n]*(?:[&«"“]|(?<=[^\S\n])(?:\p{Lu}|\d|(?:${SHORT.toLowerCase()})(?![\p{L}\p{M}\d])))`, "u");
/* eslint-enable security/detect-non-literal-regexp */

const FORM_ARTICLES = "une|des|les|la|cette|ces|ma|mes|sa|ses|notre|nos|votre|vos|leur|leurs|un";
const CONTRACT_ARTICLES = `${FORM_ARTICLES}|le|du|au|ce|mon|son`;
const determiner = (words: string): RegExp =>
  // eslint-disable-next-line security/detect-non-literal-regexp -- sources constantes, texte borné à REACH
  new RegExp(String.raw`(?<![\p{L}\p{M}\d-])(?:(${words})[^\S\n]+|(l)['’])$`, "iu");
const FORM_DETERMINER = determiner(FORM_ARTICLES);
const CONTRACT_DETERMINER = determiner(CONTRACT_ARTICLES);
/** Avant l'article, un mot qui annonce un nom : « le restaurant la SAS », « dénommée la SCI ». */
const NAMING =
  /(?<![\p{L}\p{M}])(?:soci[ée]t[ée]|st[ée]|entreprise|restaurant|bar|h[ôo]tel|caf[ée]|enseigne|marque|(?:d[ée]|sur)?nomm\p{L}{1,4}|appel\p{L}{1,5}|baptis\p{L}{1,4}|intitul\p{L}{1,4})\s+[«"“]?\s?$/iu;

/** Entre deux mots d'une énumération : connecteur, puis article facultatif. */
// eslint-disable-next-line security/detect-unsafe-regex -- appliqué à 16 caractères au plus (`enumerations`)
const LINK = /^(?:[^\S\n]?[,/][^\S\n]?|[^\S\n]+(?:et|ou|ni|vs\.?|versus)[^\S\n]+)(?:(?:une?|des|les?|la)[^\S\n]+|l['’])?$/iu;
/** Avant une énumération sans article : début de phrase, ou mot qui annonce une comparaison. */
const LIST_BEFORE =
  /(?:[.!?:;(\n]\s*|(?<![\p{L}\p{M}])(?:entre|diff[ée]ren[cs]es?|diff|comparer|comparaison|comparatif|choisir|statuts?|en)[^\S\n]+)$/iu;
/** « M. Sas et Sarl », « Mme. Sas » : le point d'une abréviation n'ouvre pas une phrase. */
const ABBREVIATION = /(?<![\p{L}\p{M}])\p{L}{1,4}\.\s*$/u;
const DISPUTE_BETWEEN = /(?<![\p{L}\p{M}])(?:litiges?|conflits?|proc[èe]s|contrats?|bail|accord|ventes?|cession|divorce|affaire|dossier)\s+entre\s+$/iu;
/** Après une énumération, des sujets qui agissent : « SAS et SCI ont signé », « SAS et SARL contre ». */
const PARTIES_AFTER = /^[^\S\n]+(?:ont|nous|contre|c\/|et)(?![\p{L}\p{M}])/iu;

const key = (word: string): string => {
  const w = word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return w === "sas" ? w : w.replace(/s(?= |$)/gu, "");
};
const plainCase = (w: string): boolean =>
  w === w.toLowerCase() || w === w.toUpperCase() || /^\p{Lu}{2,}s$/u.test(w) || (w.includes(" ") && w.slice(1) === w.slice(1).toLowerCase());
const before = (text: string, at: number): string => text.slice(Math.max(0, at - REACH), at);
const sentenceStart = (text: string, at: number): boolean => /(?:^|[.!?:;(\n])\s*$/u.test(at <= REACH ? text.slice(0, at) : `x${before(text, at)}`);

const listWords = (text: string): Found[] =>
  [...text.matchAll(WORD_RE)].map((m) => ({ start: m.index, end: m.index + m[0].length, word: m[0] }));

/** « une SAS », « la SARL », « un CDI » : après un déterminant, et sans nom derrière. */
function afterDeterminer(text: string, f: Found): boolean {
  const left = before(text, f.start);
  const m = (/^c/iu.test(f.word) ? CONTRACT_DETERMINER : FORM_DETERMINER).exec(left);
  if (!m || NAME_AFTER.test(text.slice(f.end, f.end + REACH))) return false;
  const det = m[1] ?? m[2] ?? "";
  // « les Sas », « la Sarl » : un nom de famille ou une enseigne ; « une Sarl » non.
  if (!plainCase(f.word) && !/^une?$/iu.test(det)) return false;
  const at = f.start - m[0].length;
  if (NAMING.test(before(text, at))) return false;
  // « chez La SAS » : un article à majuscule au milieu d'une phrase fait partie d'un nom.
  return det === det.toLowerCase() || sentenceStart(text, at) || !/\p{Ll}/u.test(left + f.word);
}

/** Énumérations de deux mots différents au moins (« SAS ou SARL », « un sas et sarl »), article de tête compris. */
function enumerations(text: string, found: readonly Found[]): TextSpan[] {
  const out: TextSpan[] = [];
  for (let i = 0; i < found.length; ) {
    let j = i + 1;
    while (j < found.length && found[j]!.start - found[j - 1]!.end <= 16 && LINK.test(text.slice(found[j - 1]!.end, found[j]!.start))) j++;
    const chain = found.slice(i, j);
    i = j;
    if (new Set(chain.map((f) => key(f.word))).size < 2) continue;
    const start = chain[0]!.start;
    const end = chain[chain.length - 1]!.end;
    const right = text.slice(end, end + REACH);
    if (NAME_AFTER.test(right) || PARTIES_AFTER.test(right)) continue;
    const left = before(text, start);
    if (afterDeterminer(text, chain[0]!)) out.push({ start: start - (CONTRACT_DETERMINER.exec(left)?.[0].length ?? 0), end });
    else if ((sentenceStart(text, start) || LIST_BEFORE.test(left)) && !DISPUTE_BETWEEN.test(left) && !ABBREVIATION.test(left)) out.push({ start, end });
  }
  return out;
}

/**
 * Positions de `text` qui peuvent rester lisibles : mots de la liste en emploi générique. Une détection n'est
 * levée que si elle tient tout entière dans l'une d'elles (`staysReadable`) : « SARL CTT » ne l'est jamais.
 */
export function readableFormSpans(text: string): TextSpan[] {
  const found = listWords(text);
  return [...found.filter((f) => afterDeterminer(text, f)), ...enumerations(text, found)];
}

export const staysReadable = (spans: readonly TextSpan[], s: TextSpan): boolean => spans.some((g) => g.start <= s.start && s.end <= g.end);

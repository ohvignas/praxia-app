// Découpe d'une longue conversation en morceaux résumables : chacun tient dans la fenêtre du modèle ET sous le plafond de
// masquage de @praxia/pii-detector (au-delà, l'envoi est refusé). Un texte déjà analysé (cache de la conversation) ne
// compte pas. Un texte trop long n'est coupé qu'entre deux phrases ou deux lignes, jamais au milieu d'un nom.
import {
  countGlinerWindows,
  decodeJsonTexts,
  PII_MASKING_TIMEOUT_BASE_MS,
  PII_MASKING_TIMEOUT_MAX_MS,
  PII_MASKING_TIMEOUT_PER_WINDOW_MS,
  type DetectionCache,
} from "@praxia/pii-detector";

/** Fenêtres d'analyse permises par envoi : celles qui tiennent dans le plafond de durée du masquage (36 pour 120 s). */
export const MAX_MASKING_WINDOWS = Math.floor(
  (PII_MASKING_TIMEOUT_MAX_MS - PII_MASKING_TIMEOUT_BASE_MS) / PII_MASKING_TIMEOUT_PER_WINDOW_MS,
);

let maskedWordsLimit: number | null = null;

/** Nombre de mots qui remplit ces fenêtres, d'après le découpage réel du détecteur. */
export function maxMaskedWords(): number {
  if (maskedWordsLimit !== null) return maskedWordsLimit;
  let low = 0;
  let high = MAX_MASKING_WINDOWS * 1_000;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (countGlinerWindows("a ".repeat(mid)) <= MAX_MASKING_WINDOWS) low = mid;
    else high = mid - 1;
  }
  return (maskedWordsLimit = low);
}

/** Mots que le détecteur devra analyser (mêmes textes décodés que le masquage), hors textes déjà en cache. */
export function maskedWords(texts: readonly string[], cache?: DetectionCache): number {
  const decoded = decodeJsonTexts(texts);
  let words = 0;
  for (const text of [...decoded.leaves, ...decoded.checks.map((c) => c.decoded)]) {
    const nfc = text.normalize("NFC");
    if (!cache?.get(nfc)) words += countGlinerWindows(nfc, 1, 0);
  }
  return words;
}

export interface SummaryPiece {
  role: string;
  content: string;
}

/** Texte d'un message, ou l'un de ses textes ; `message` = position du message. */
export interface SummaryUnit extends SummaryPiece {
  message: number;
}

export interface ChunkCursor {
  unit: number;
  offset: number;
}

export interface ChunkLimits {
  maxChars: number;
  /** Infinity quand rien n'est masqué (moteur local). */
  maxWords: number;
  wordsOf: (text: string) => number;
}

/** Aucun endroit sûr où couper : rien n'est envoyé. */
export class UnsplittableTextError extends Error {
  constructor() {
    super("résumé : texte trop long sans fin de phrase ni de ligne où couper");
    this.name = "UnsplittableTextError";
  }
}

/** Dernière fin de paragraphe, de phrase ou de ligne dans la seconde moitié de [0, end) ; 0 si aucune. */
function safeCut(text: string, end: number): number {
  if (end >= text.length) return text.length;
  const half = Math.floor(end / 2);
  const paragraph = text.lastIndexOf("\n\n", end - 2);
  if (paragraph >= half) return paragraph + 2;
  const tail = text.slice(half, end);
  const last = (pattern: RegExp): number => {
    let cut = 0;
    for (const m of tail.matchAll(pattern)) cut = half + m.index + m[0].length;
    return cut;
  };
  // Quatre minuscules ou chiffres avant le point : « M. », « Mme. », « Mlle. » et les initiales ne finissent pas une phrase.
  const sentence = last(/(?<=[\p{Ll}\p{N})»]{4})[.!?…]\s+(?=\S)/gu);
  if (sentence > 0) return sentence;
  const line = text.lastIndexOf("\n", end - 1);
  if (line >= half) return line + 1;
  // En dernier : entre deux mots en minuscules, donc ni dans un nom propre ni dans un numéro.
  return last(/(?<=\p{Ll}{2}) (?=\p{Ll}{2})/gu);
}

function cutPiece(text: string, limits: ChunkLimits): string {
  let end = Math.min(text.length, limits.maxChars);
  for (;;) {
    const cut = safeCut(text, end);
    if (cut <= 0) throw new UnsplittableTextError();
    const piece = text.slice(0, cut);
    const words = limits.wordsOf(piece);
    if (words <= limits.maxWords) return piece;
    end = Math.floor(cut * Math.min(0.9, limits.maxWords / words));
  }
}

/** Morceau suivant à partir de `from`. Un message entier est gardé d'un seul tenant dès qu'il tient dans un morceau. */
export function takeChunk(
  units: readonly SummaryUnit[],
  from: ChunkCursor,
  limits: ChunkLimits,
): { pieces: SummaryPiece[]; next: ChunkCursor } {
  const pieces: SummaryPiece[] = [];
  let chars = limits.maxChars;
  let words = limits.maxWords;
  let { unit, offset } = from;
  for (; unit < units.length; unit++, offset = 0) {
    const { role, content } = units[unit]!;
    const text = content.slice(offset);
    // Étiquette du rôle : quelques caractères et un mot.
    const label = role.length + 3;
    const fits = text.length + label <= chars;
    const cost = fits ? limits.wordsOf(text) + 1 : 0;
    if (fits && cost <= words) {
      pieces.push({ role, content: text });
      chars -= text.length + label;
      words -= cost;
      continue;
    }
    if (pieces.length > 0) break;
    const piece = cutPiece(text, { ...limits, maxChars: limits.maxChars - label, maxWords: limits.maxWords - 1 });
    return { pieces: [{ role, content: piece }], next: { unit, offset: offset + piece.length } };
  }
  return { pieces, next: { unit, offset } };
}

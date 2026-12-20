// Pré/post-traitement GLiNER « span-level » (markerV0), porté de la lib
// `gliner` (Knowledgator, SpanProcessor/SpanDecoder) et de l'implémentation
// Python de référence. Fonctions pures, sans ONNX ni tokenizer concret :
// testables unitairement.
//
// Écart volontaire avec `gliner` JS : le découpage en mots est Unicode
// (comme le `\w` de Python). La regex ASCII de la lib JS coupait « Bérard »
// en « B », « é », « rard ».

export type GlinerDecodeReason = "word_count_mismatch" | "logits_shape_mismatch" | "span_out_of_range";

/**
 * Incohérence entre l'entrée encodée et la sortie du modèle (nombre de mots,
 * forme des logits, indices). Le message ne contient JAMAIS le texte analysé.
 * En mode strict, cette erreur fait refuser l'envoi.
 */
export class GlinerDecodeError extends Error {
  readonly reason: GlinerDecodeReason;
  constructor(reason: GlinerDecodeReason) {
    super(`[pii-detector] décodage GLiNER incohérent (${reason})`);
    this.name = "GlinerDecodeError";
    this.reason = reason;
  }
}

export interface WordSpan {
  text: string;
  /** Offset caractère (inclus). */
  start: number;
  /** Offset caractère (exclusif). */
  end: number;
}

export interface StrippedText {
  /** Texte sans caractères de format (\p{Cf}) ; U+200B devient une espace. */
  text: string;
  /**
   * `toOriginal[i]` = offset (unité UTF-16) dans le texte d'origine de l'unité
   * `i` du texte nettoyé ; `toOriginal[text.length]` = longueur d'origine.
   */
  toOriginal: number[];
}

const FORMAT_CHAR = /\p{Cf}/u;
/** U+200B ESPACE SANS CHASSE : un séparateur de mots, pas un caractère interne. */
const ZERO_WIDTH_SPACE = "\u200B";

/**
 * Retire les caractères de format invisibles (U+00AD trait d'union
 * conditionnel, U+2060 gluon, BOM, ZWJ…) qui, sinon,
 * coupent un mot en deux pour le modèle (« Hor\u00ADtense » → « Hor », « tense »).
 * Exception : U+200B sépare deux mots ; il devient une espace (même longueur,
 * offsets 1:1), sinon « Jean\u200BDupont » serait vu comme un seul mot.
 */
export function stripFormatChars(text: string): StrippedText {
  let out = "";
  const toOriginal: number[] = [];
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i) ?? 0;
    const ch = String.fromCodePoint(cp);
    if (ch === ZERO_WIDTH_SPACE) {
      out += " ";
      toOriginal.push(i);
    } else if (!FORMAT_CHAR.test(ch)) {
      out += ch;
      for (let k = 0; k < ch.length; k++) toOriginal.push(i + k);
    }
    i += ch.length;
  }
  toOriginal.push(text.length);
  return { text: out, toOriginal };
}

/** Découpe un texte en mots (équivalent Unicode de `\w+(?:[-_]\w+)*|\S`). */
export function splitWords(text: string): WordSpan[] {
  // eslint-disable-next-line security/detect-unsafe-regex -- chaque répétition du groupe exige un séparateur [-_] littéral : pas de chevauchement, backtracking linéaire
  const re = /[\p{L}\p{M}\p{N}_]+(?:[-_][\p{L}\p{M}\p{N}_]+)*|\S/gu;
  const out: WordSpan[] = [];
  for (const m of text.matchAll(re)) {
    out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/** `max_len` du modèle épinglé (`gliner_multi_pii-v1`, manifest gelé) : mots par fenêtre. */
export const GLINER_MAX_WORDS = 384;
/** Recouvrement (en mots) entre fenêtres, pour ne pas couper une entité. */
export const GLINER_WINDOW_OVERLAP_WORDS = 32;

/**
 * Nombre de fenêtres que GLiNER traitera pour `text` (même découpe que
 * l'inférence : caractères de format retirés, puis `splitWords`). 0 si aucun mot.
 */
export function countGlinerWindows(
  text: string,
  maxWords: number = GLINER_MAX_WORDS,
  overlap: number = GLINER_WINDOW_OVERLAP_WORDS,
): number {
  const count = splitWords(stripFormatChars(text).text).length;
  return count === 0 ? 0 : windowWords(count, maxWords, overlap).length;
}

/** Fenêtres de mots [from, to) avec recouvrement, pour les textes > maxWords. */
export function windowWords(
  count: number,
  maxWords: number,
  overlap: number,
): Array<{ from: number; to: number }> {
  if (count <= maxWords) return [{ from: 0, to: count }];
  const stride = Math.max(1, maxWords - overlap);
  const out: Array<{ from: number; to: number }> = [];
  for (let from = 0; ; from += stride) {
    const to = Math.min(from + maxWords, count);
    out.push({ from, to });
    if (to === count) break;
  }
  return out;
}

/** Encodeur de sous-tokens minimal (adapté depuis un tokenizer transformers.js). */
export interface TokenEncoder {
  readonly clsId: number;
  readonly sepId: number;
  /** Ids des sous-tokens d'un mot, SANS tokens spéciaux. */
  encodeWord(word: string): number[];
}

export interface EncodedInput {
  inputIds: number[];
  attentionMask: number[];
  wordsMask: number[];
  /** Nombre de mots VUS par le modèle (mots du texte qui produisent ≥ 1 token). */
  textLength: number;
  /**
   * Table indice modèle → indice dans `words` (longueur `textLength`). Un mot
   * qui ne produit aucun token (caractère de contrôle, U+0001…) est absent :
   * le modèle ne le voit pas, il ne doit donc pas compter dans `text_lengths`.
   */
  wordIndices: number[];
  /** Paires (start, end) aplaties, longueur 2 × numSpans. */
  spanIdx: number[];
  spanMask: boolean[];
  numSpans: number;
}

/**
 * Construit les entrées du modèle pour UN texte (batch de 1) :
 * `[CLS] <<ENT>> label₁ … <<ENT>> labelₙ <<SEP>> mot₁ … motₖ [SEP]`.
 * `words_mask` numérote (1..k) le PREMIER sous-token de chaque mot du texte.
 */
export function encodeGlinerInput(
  words: readonly string[],
  labels: readonly string[],
  enc: TokenEncoder,
  maxWidth: number,
): EncodedInput {
  const prompt: string[] = [];
  for (const label of labels) prompt.push("<<ENT>>", label);
  prompt.push("<<SEP>>");

  const inputIds = [enc.clsId];
  const wordsMask = [0];
  for (const marker of prompt) {
    for (const id of enc.encodeWord(marker)) {
      inputIds.push(id);
      wordsMask.push(0);
    }
  }
  const wordIndices: number[] = [];
  let wordIndex = 1;
  words.forEach((word, i) => {
    const ids = enc.encodeWord(word);
    if (ids.length === 0) return; // invisible pour le modèle : ni word_mask ni span
    wordIndices.push(i);
    ids.forEach((id, sub) => {
      inputIds.push(id);
      wordsMask.push(sub === 0 ? wordIndex++ : 0);
    });
  });
  inputIds.push(enc.sepId);
  wordsMask.push(0);

  const textLength = wordIndices.length;
  // Invariant : words_mask numérote exactement 1..textLength.
  if (wordIndex - 1 !== textLength) throw new GlinerDecodeError("word_count_mismatch");

  const spanIdx: number[] = [];
  const spanMask: boolean[] = [];
  for (let i = 0; i < textLength; i++) {
    for (let w = 0; w < maxWidth; w++) {
      spanIdx.push(i, Math.min(i + w, textLength - 1));
      spanMask.push(i + w < textLength);
    }
  }

  return {
    inputIds,
    attentionMask: inputIds.map(() => 1),
    wordsMask,
    textLength,
    wordIndices,
    spanIdx,
    spanMask,
    numSpans: spanMask.length,
  };
}

export interface DecodedSpan {
  text: string;
  /** Offsets caractères dans le texte complet. */
  start: number;
  end: number;
  label: string;
  score: number;
  /** Indices de mots (inclus) dans le texte complet, pour le greedy. */
  startWord: number;
  endWord: number;
}

const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

/**
 * Décode les logits `[1, L, maxWidth, C]` d'une fenêtre en spans, puis applique
 * un greedy « flat NER » (aucun chevauchement).
 * `wordIndices[k]` = indice, dans `words` (texte complet), du k-ième mot VU par
 * le modèle (cf. `EncodedInput.wordIndices`, décalé de l'origine de la fenêtre).
 * Défaut : tous les mots de `words`.
 * `yielding` : voir `greedyFlat`.
 * Toute incohérence (taille des logits, indice hors texte) lève
 * `GlinerDecodeError` : on ne masque jamais « au jugé ».
 */
export function decodeSpans(
  logits: ArrayLike<number>,
  words: readonly WordSpan[],
  text: string,
  labels: readonly string[],
  maxWidth: number,
  threshold: number,
  wordIndices: readonly number[] = words.map((_, i) => i),
  yielding: ReadonlySet<string> = new Set(),
): DecodedSpan[] {
  const numLabels = labels.length;
  const windowLength = wordIndices.length;
  if (logits.length !== windowLength * maxWidth * numLabels) {
    throw new GlinerDecodeError("logits_shape_mismatch");
  }
  const spans: DecodedSpan[] = [];
  for (let id = 0; id < logits.length; id++) {
    const score = sigmoid(logits[id] ?? Number.NEGATIVE_INFINITY);
    if (score < threshold) continue;
    const start = Math.floor(id / (maxWidth * numLabels));
    const end = start + (Math.floor(id / numLabels) % maxWidth);
    if (end >= windowLength) continue; // span masqué (déborde la fenêtre)
    const startWord = wordIndices[start];
    const endWord = wordIndices[end];
    const first = startWord === undefined ? undefined : words[startWord];
    const last = endWord === undefined ? undefined : words[endWord];
    const label = labels[id % numLabels];
    if (!first || !last || label === undefined || startWord === undefined || endWord === undefined) {
      throw new GlinerDecodeError("span_out_of_range");
    }
    spans.push({
      text: text.slice(first.start, last.end),
      start: first.start,
      end: last.end,
      label,
      score,
      startWord,
      endWord,
    });
  }
  return greedyFlat(spans, yielding);
}

/**
 * Garde les spans par score décroissant en rejetant tout chevauchement de mots. Un label de
 * `yielding` passe après tous les autres : il n'écarte jamais un span d'un autre label.
 */
export function greedyFlat(
  spans: readonly DecodedSpan[],
  yielding: ReadonlySet<string> = new Set(),
): DecodedSpan[] {
  const kept: DecodedSpan[] = [];
  for (const s of [...spans].sort(
    (a, b) => Number(yielding.has(a.label)) - Number(yielding.has(b.label)) || b.score - a.score,
  )) {
    const overlaps = kept.some((k) => !(s.startWord > k.endWord || k.startWord > s.endWord));
    if (!overlaps) kept.push(s);
  }
  return kept.sort((a, b) => a.start - b.start);
}

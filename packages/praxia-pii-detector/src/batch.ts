// Regroupement des feuilles pour GLiNER (I5) : une sortie d'outil de 20 000 objets donne
// des dizaines de milliers de petites feuilles ; un appel GLiNER par feuille prendrait des
// heures. Les feuilles sont jointes par un séparateur en lots bornés, puis les entités
// trouvées sur un lot sont ramenées à chaque feuille par leurs offsets.

import type { PiiEntity } from "./types.js";

/** Séparateur entre deux feuilles d'un lot : une frontière de mot et de phrase pour GLiNER. */
export const BATCH_SEPARATOR = "\n\n";
/** Taille max d'un lot (caractères). Une feuille plus longue forme un lot à elle seule. */
export const GLINER_BATCH_MAX_CHARS = 4_000;

export interface LeafBatch {
  text: string;
  /** Pour chaque feuille du lot : son index d'origine et sa plage dans `text`. */
  ranges: Array<{ index: number; start: number; end: number }>;
}

/** Regroupe `texts` (dans l'ordre) en lots d'au plus `maxChars` caractères. */
export function packBatches(
  texts: ReadonlyArray<{ index: number; text: string }>,
  maxChars = GLINER_BATCH_MAX_CHARS,
): LeafBatch[] {
  const batches: LeafBatch[] = [];
  let cur: LeafBatch | null = null;
  for (const { index, text } of texts) {
    const extra = (cur && cur.ranges.length > 0 ? BATCH_SEPARATOR.length : 0) + text.length;
    if (!cur || (cur.ranges.length > 0 && cur.text.length + extra > maxChars)) {
      cur = { text: "", ranges: [] };
      batches.push(cur);
    }
    if (cur.ranges.length > 0) cur.text += BATCH_SEPARATOR;
    const start = cur.text.length;
    cur.text += text;
    cur.ranges.push({ index, start, end: cur.text.length });
  }
  return batches;
}

/**
 * Entités d'un lot ramenées à une feuille : offsets relatifs à la feuille, valeur reprise
 * dans la feuille. Une entité à cheval sur deux feuilles est coupée en deux (sur-masquage
 * accepté) ; un morceau vide ou fait seulement d'espaces est écarté.
 *
 * Avec `batchText` : une entité dont la valeur n'est pas le texte du lot à ses offsets
 * (incohérente) ne peut pas être rattachée à une feuille par ses offsets. Elle est alors
 * rendue à CHAQUE feuille avec sa valeur d'origine, comme hors lot où elle est masquée par
 * sa valeur : une détection n'est jamais perdue (sur-masquage accepté).
 */
export function entitiesForRange(
  entities: readonly PiiEntity[],
  leaf: string,
  range: { start: number; end: number },
  batchText?: string,
): PiiEntity[] {
  const out: PiiEntity[] = [];
  for (const e of entities) {
    if (batchText !== undefined && batchText.slice(e.start, e.end) !== e.value) {
      if (e.value.trim().length > 0) {
        out.push({ ...e, start: Math.min(e.start, leaf.length), end: Math.min(e.end, leaf.length) });
      }
      continue;
    }
    const s = Math.max(e.start, range.start);
    const t = Math.min(e.end, range.end);
    if (s >= t) continue;
    const value = leaf.slice(s - range.start, t - range.start);
    if (value.trim().length === 0) continue;
    out.push({ ...e, start: s - range.start, end: t - range.start, value });
  }
  return out;
}

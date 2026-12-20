// Détecteur PII basé regex (rapide, déterministe, priorité haute).
import type { PiiEntity, PiiType } from "./types.js";
import { COMMON_PATTERNS, type PatternDef } from "./patterns/common.js";
import { FR_PATTERNS } from "./patterns/avocats-fr.js";
import { QC_PATTERNS } from "./patterns/avocats-qc.js";

// Ordre = priorité décroissante. Les patterns spécifiques (SIRET, NIR, etc.)
// doivent passer AVANT les génériques (credit_card) sinon les numéros à
// 14 chiffres Luhn-valides type SIRET seraient classés en credit_card.
const ALL_PATTERNS: readonly PatternDef[] = [...FR_PATTERNS, ...QC_PATTERNS, ...COMMON_PATTERNS];

/**
 * Détecte les PII via regex sur `text`. Retourne les entités triées par `start`.
 * Les chevauchements sont résolus en gardant la plus longue (et en cas d'égalité,
 * la plus prioritaire selon l'ordre des patterns dans `ALL_PATTERNS`).
 */
export function detectRegex(text: string, options: { types?: PiiType[] } = {}): PiiEntity[] {
  const filter = options.types ? new Set(options.types) : null;
  const raw: PiiEntity[] = [];

  // priorité = index dans ALL_PATTERNS (plus bas = plus prioritaire si égalité de longueur)
  for (let priority = 0; priority < ALL_PATTERNS.length; priority++) {
    const def = ALL_PATTERNS[priority];
    if (!def) continue;
    if (filter && !filter.has(def.type)) continue;

    // eslint-disable-next-line security/detect-non-literal-regexp -- source comes from a typed PatternDef literal
    const regex = new RegExp(
      def.regex.source,
      def.regex.flags.includes("g") ? def.regex.flags : `${def.regex.flags}g`,
    );
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      const value = m[0];
      if (def.validate && !def.validate(value)) continue;
      raw.push({
        type: def.type,
        method: "regex",
        start: m.index,
        end: m.index + value.length,
        value,
        confidence: 1,
      });
      // Avoid infinite loop on empty match
      if (m.index === regex.lastIndex) regex.lastIndex++;
    }
  }

  return dedupeOverlaps(raw);
}

/**
 * Quand deux entités se chevauchent on garde la plus longue.
 * Égalité de longueur → on garde la première (ordre des patterns = priorité).
 * Hypothèse : `raw` est dans l'ordre de découverte (donc priorité respectée).
 */
function dedupeOverlaps(raw: PiiEntity[]): PiiEntity[] {
  const sorted = [...raw].sort((a, b) => a.start - b.start || b.end - a.end);
  const result: PiiEntity[] = [];
  for (const entity of sorted) {
    const last = result[result.length - 1];
    if (!last) {
      result.push(entity);
      continue;
    }
    // Chevauchement ?
    if (entity.start < last.end) {
      const lastLen = last.end - last.start;
      const curLen = entity.end - entity.start;
      if (curLen > lastLen) {
        // remplace last par entity
        result[result.length - 1] = entity;
      }
      // sinon on garde last (qui est plus long ou de priorité égale arrivée avant)
      continue;
    }
    result.push(entity);
  }
  return result;
}

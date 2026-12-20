// Calcul de la chaîne de hash (Merkle simple, linéaire) pour audit_log.
//
// Invariant : entry_hash = sha256(prev_log_hash || canonicalJson(data))
//   - prev_log_hash = null pour la 1re entrée (genesis), sinon entry_hash de
//     l'entrée précédente
//   - canonicalJson : JSON déterministe avec clés triées alphabétiquement
//
// Toute modification d'une ligne casse son entry_hash → casse aussi le
// prev_log_hash de la ligne suivante → toute la chaîne après le point de
// tampering devient invalide.
import { createHash } from "node:crypto";

import type { AuditHashable } from "./types.js";

/** Marqueur utilisé en lieu et place de prev_log_hash pour la 1re entrée. */
export const GENESIS_PREV_HASH = "GENESIS";

/**
 * Encode `data` en JSON canonique : clés triées récursivement, pas d'espace
 * superflu, valeurs `undefined` exclues, `null` préservé.
 */
export function canonicalJson(data: unknown): string {
  return JSON.stringify(sortKeys(data));
}

function sortKeys(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(sortKeys);
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    const v = obj[key];
    if (v === undefined) continue;

    sorted[key] = sortKeys(v);
  }
  return sorted;
}

/**
 * Calcule l'`entry_hash` d'une entrée.
 *
 * @param prevHash hash de l'entrée précédente. `null` pour la 1re entrée
 *                 (genesis) ; on substitue alors `GENESIS_PREV_HASH`.
 * @param data champs canonicalisés de l'entrée (= AuditHashable).
 * @returns chaîne hex de 64 caractères.
 */
export function computeEntryHash(prevHash: string | null, data: AuditHashable): string {
  const prev = prevHash ?? GENESIS_PREV_HASH;
  const payload = prev + canonicalJson(data);
  return createHash("sha256").update(payload).digest("hex");
}

/**
 * Calcule `entry_hash` pour une SUITE d'entrées (utile pour les seeds/tests
 * et la migration initiale d'un journal existant).
 *
 * Retourne la liste enrichie de `{ prev_log_hash, entry_hash }`.
 */
export function chainEntries(
  entries: readonly AuditHashable[],
): readonly { data: AuditHashable; prev_log_hash: string | null; entry_hash: string }[] {
  const result: { data: AuditHashable; prev_log_hash: string | null; entry_hash: string }[] = [];
  let prev: string | null = null;
  for (const data of entries) {
    const entry_hash = computeEntryHash(prev, data);
    result.push({ data, prev_log_hash: prev, entry_hash });
    prev = entry_hash;
  }
  return result;
}

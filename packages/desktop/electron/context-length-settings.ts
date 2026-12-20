import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Persistance de la TAILLE DE CONTEXTE (num_ctx) choisie par l'utilisateur dans
 * Réglages › Modèle IA. Sans override, l'app retombe sur la reco adaptative-RAM
 * (`pickContextLength`). L'override est borné `[CONTEXT_FLOOR, CONTEXT_ABSOLUTE_MAX]`
 * à la lecture comme à l'écriture (jamais une valeur absurde qui ferait swapper).
 */
const FILE_NAME = "context-length.json";

/** Lit l'override num_ctx persisté (entier positif), ou `null` si absent/invalide. */
export function readContextLengthOverride(dir: string): number | null {
  const path = join(dir, FILE_NAME);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as { contextLength?: unknown };
    const value = parsed.contextLength;
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : null;
  } catch {
    return null;
  }
}

/** Persiste l'override num_ctx (écriture atomique). */
export function saveContextLengthOverride(dir: string, contextLength: number): void {
  const path = join(dir, FILE_NAME);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: 1, contextLength: Math.round(contextLength) }, null, 2), "utf8");
  renameSync(tmp, path);
}

/** Supprime l'override → retour à la reco adaptative-RAM (utilisé par l'auto-revert). */
export function clearContextLengthOverride(dir: string): void {
  rmSync(join(dir, FILE_NAME), { force: true });
}

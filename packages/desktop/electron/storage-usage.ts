// Mesure réelle de l'espace disque occupé par les données Praxia (DB chiffrée,
// dossiers/pièces, modèles IA). Lecture seule, best-effort : les chemins
// inaccessibles comptent pour 0 plutôt que de faire échouer la mesure.
import { lstatSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import type { PraxiaStorageLayout } from "./storage-config";

/** Taille récursive d'un fichier/dossier en octets. Ignore les liens symboliques. */
export function directorySize(targetPath: string): number {
  try {
    const stats = lstatSync(targetPath);
    if (stats.isSymbolicLink()) return 0;
    if (!stats.isDirectory()) return stats.size;
    return readdirSync(targetPath).reduce((sum, entry) => sum + directorySize(path.join(targetPath, entry)), 0);
  } catch {
    try {
      return statSync(targetPath).size;
    } catch {
      return 0;
    }
  }
}

export interface StorageUsage {
  /** Total réel sous la racine de stockage. */
  totalBytes: number;
  /** Sous-ensemble : modèles IA locaux (Ollama). */
  modelsBytes: number;
  /** Reste : dossiers, pièces, DB chiffrée, index vectoriels. */
  dataBytes: number;
}

/**
 * Calcule l'espace réellement occupé sur disque pour un layout de stockage.
 * `total` = tout sous `dataRoot` ; `models` = dossier des modèles ; `data` =
 * le reste (total − models, jamais négatif).
 */
export function computeStorageUsage(layout: PraxiaStorageLayout): StorageUsage {
  const totalBytes = directorySize(layout.dataRoot);
  const modelsBytes = directorySize(layout.ollamaModelsDir);
  const dataBytes = Math.max(0, totalBytes - modelsBytes);
  return { totalBytes, modelsBytes, dataBytes };
}

/**
 * Cache à TTL court autour de `computeStorageUsage`. Le scan récursif synchrone
 * peut bloquer le process principal plusieurs secondes sur de gros dossiers de
 * modèles (Go) ; l'IPC `storage-info` étant appelé à répétition, on évite de
 * recalculer à chaque appel. Le premier appel (ou le premier après expiration du
 * TTL) calcule ; les suivants dans la fenêtre renvoient la valeur mémorisée.
 *
 * `now`/`ttlMs` sont injectables pour les tests (horloge déterministe).
 */
export function createStorageUsageCache(opts?: {
  ttlMs?: number;
  now?: () => number;
  compute?: (layout: PraxiaStorageLayout) => StorageUsage;
}): (layout: PraxiaStorageLayout) => StorageUsage {
  const ttlMs = opts?.ttlMs ?? 30_000;
  const now = opts?.now ?? Date.now;
  const compute = opts?.compute ?? computeStorageUsage;
  let cached: { value: StorageUsage; at: number } | null = null;
  return (layout: PraxiaStorageLayout): StorageUsage => {
    const t = now();
    if (cached !== null && t - cached.at < ttlMs) return cached.value;
    const value = compute(layout);
    cached = { value, at: t };
    return value;
  };
}

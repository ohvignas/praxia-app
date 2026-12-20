// Réponse de l'IPC praxia:storage-info (Réglages › Stockage) : construction PURE, testée à
// l'exécution. main.ts rassemble les entrées (disque, choix du modèle, RAM) et l'appelle.
import { formatBytes } from "./format-units";

/**
 * Modèle d'EMBEDDING requis par le backend (recherche vectorielle des pièces).
 * SSOT = défaut backend (production-context OLLAMA_EMBED_MODEL || "bge-m3").
 */
export const PRAXIA_EMBED_MODEL = "bge-m3";

/** Taille sur disque de bge-m3 (≈ 1,2 Go) : seule source pour l'affichage et les calculs d'espace. */
export const PRAXIA_EMBED_MODEL_BYTES = 1.2 * 1024 ** 3;

/** Espace libre exigé avant d'installer bge-m3 : sa taille + 25 % de marge (≈ 1,5 Go). */
export function embedModelRequiredFreeBytes(): number {
  return PRAXIA_EMBED_MODEL_BYTES * 1.25;
}

export interface StorageInfoInput {
  /** null = stockage pas encore configuré. */
  dataRoot: string | null;
  totalMemBytes: number;
  /** Modèle de chat EFFECTIF (choix persisté > reco RAM). */
  chatModel: { id: string; name: string; sizeLabel: string };
  contextLength: number;
  /** Espace initial estimé (base + embeddings + modèle de chat). */
  requiredBytes: number;
  /** Espace réellement occupé (best-effort) ; null = non mesuré, on n'invente rien. */
  usage: { totalBytes: number; modelsBytes: number; dataBytes: number } | null;
}

export function buildStorageInfo(input: StorageInfoInput) {
  const { usage } = input;
  return {
    configured: input.dataRoot !== null,
    dataRoot: input.dataRoot,
    // RAM totale réelle (Go) : le wizard en déduit le palier machine.
    totalRamGb: Math.round((input.totalMemBytes / 1024 ** 3) * 10) / 10,
    modelId: input.chatModel.id,
    modelName: input.chatModel.name,
    modelSize: input.chatModel.sizeLabel,
    contextLength: input.contextLength,
    // Modèle d'embeddings RÉELLEMENT installé et utilisé par le backend (OLLAMA_EMBED_MODEL).
    embeddingName: PRAXIA_EMBED_MODEL,
    embeddingSize: `≈ ${formatBytes(PRAXIA_EMBED_MODEL_BYTES)}`,
    requiredSpace: formatBytes(input.requiredBytes),
    usage: usage
      ? {
          totalBytes: usage.totalBytes,
          totalLabel: formatBytes(usage.totalBytes),
          modelsBytes: usage.modelsBytes,
          modelsLabel: formatBytes(usage.modelsBytes),
          dataBytes: usage.dataBytes,
          dataLabel: formatBytes(usage.dataBytes),
        }
      : null,
  };
}

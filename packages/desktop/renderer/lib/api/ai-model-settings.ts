import { apiFetch } from "./client";

export type AiModelMode = "local" | "online";

/** Vue serveur du réglage « Modèle IA ». La clé n'est JAMAIS renvoyée (hasKey + keyHint « …abcd »). */
export interface AiModelSettingsView {
  mode: AiModelMode;
  modelId: string;
  models: Array<{ id: string; label: string }>;
  hasKey: boolean;
  keyHint: string | null;
  /** null si aucun consentement, ou s'il porte sur un texte antérieur. */
  consentAt: string | null;
  /** Consentement donné sur un texte antérieur : l'accord est à redemander. */
  consentOutdated?: boolean;
  /** Moteur réellement utilisé par l'assistant. */
  effective: AiModelMode;
  /** Fournisseur du moteur en ligne effectif (`mistral`, …, ou `unverified`) ; null en local. */
  effectiveProviderId?: string | null;
  /** Fenêtre de contexte (tokens) du moteur en ligne ; absente en local (et sur un serveur ancien). */
  contextWindow?: number;
  /** Fenêtre du modèle en ligne ; null = taille inconnue ; absente en local (et sur un serveur ancien). */
  contextWindowMax?: number | null;
  /** Contexte choisi pour le modèle en ligne ; null = Auto ; absent sur un serveur ancien. */
  contextLimit?: number | null;
  /** État par fournisseur ; `models` y comprend les modèles personnalisés retenus (`origin: "unverified"`). */
  providers?: Array<{ providerId: string; models: Array<{ id: string; origin: string }> }>;
}

export const getAiModelSettings = () => apiFetch<AiModelSettingsView>("/v1/settings/ai-model");

/** `apiKey` : à envoyer UNIQUEMENT quand l'avocat (re)saisit une clé (absent = conservée ; null = effacée). */
export const putAiModelSettings = (body: {
  mode: AiModelMode;
  /** Absent : le serveur garde le fournisseur actif. Les Réglages › OpenRouter envoient toujours `openrouter`. */
  providerId?: string;
  modelId?: string;
  apiKey?: string | null;
  consent?: boolean;
  /** Absent : conservé ; null : Auto ; nombre : jetons. */
  contextLimit?: number | null;
}) =>
  apiFetch<AiModelSettingsView>("/v1/settings/ai-model", {
    method: "PUT",
    body: JSON.stringify(body),
  });

/** `providerId` absent : le serveur teste la clé du fournisseur actif. Les Réglages › OpenRouter envoient toujours `openrouter`. */
export const testAiModelConnection = (providerId?: string) =>
  apiFetch<{ ok: boolean; message: string }>("/v1/settings/ai-model/test", {
    method: "POST",
    ...(providerId ? { body: JSON.stringify({ providerId }) } : {}),
  });

/** Résultat de la route des modèles d'un fournisseur (modèle personnalisé compris, marqué `unverified`). */
export type AiModelModelsResult =
  | { ok: true; models: Array<{ id: string; label: string; origin: "verified" | "unverified" }> }
  | { ok: false; reason?: string; message: string };

/** Modèle personnalisé OpenRouter : retenu hors liste par le serveur, sans appel au fournisseur (non vérifié par Praxia). */
export const keepCustomOnlineModel = (customModelId: string) =>
  apiFetch<AiModelModelsResult>("/v1/settings/ai-model/models", {
    method: "POST",
    body: JSON.stringify({ providerId: "openrouter", customModelId }),
  });

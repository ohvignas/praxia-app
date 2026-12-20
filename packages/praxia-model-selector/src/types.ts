// Types publics — sélecteur de modèle Praxia.

export type Tier = "leger" | "standard" | "bon" | "pro" | "elite";

export interface HardwareInfo {
  ramGb: number;
  cpuArch: string;
  gpu?: {
    vendor: string;
    model: string;
    vramGb: number | undefined;
  };
  diskFreeGb: number;
}

/** Catalogue interne — un modèle local Ollama avec son profil. */
export interface LocalModel {
  slug: string;
  ollamaPullId: string;
  displayName: string;
  family: "phi" | "mistral" | "gemma" | "qwen" | "llama";
  minRamGb: number;
  /** Tier minimum auquel le modèle est utilisable. */
  tier: Tier;
  /** Taille approximative en Go (quantization Q5_K_M). */
  sizeGb: number;
  /** Fenêtre de contexte maximale (tokens). */
  contextWindow: number;
  /** Optimisé pour : "chat" | "long_doc" | "legal_analysis" | "embed". */
  specialty: "chat" | "long_doc" | "legal_analysis" | "embed";
  /** Vision (lit les pièces scannées). Optionnel — rétrocompat. */
  multimodal?: boolean;
  /** Vitesse perçue 1–5 (étude 2026-06-10). Optionnel — rétrocompat. */
  speedRating?: 1 | 2 | 3 | 4 | 5;
  /** Profondeur de raisonnement 1–5 (étude 2026-06-10). Optionnel — rétrocompat. */
  reasoningRating?: 1 | 2 | 3 | 4 | 5;
}

/** Les 3 choix proposés à l'onboarding pour un palier machine donné. */
export interface TierModelChoices {
  fast: LocalModel;
  balanced: LocalModel;
  powerful: LocalModel;
  /** Carte recommandée (présélectionnée) — toujours « balanced » = le qwen le plus capable
   *  qui rentre (prefill rapide, dominant en RAG permanent ; étude 2026-06-14). */
  recommended: "fast" | "balanced" | "powerful";
}

export interface SelectionContext {
  /** Prompt à envoyer (en tokens approximatifs). */
  promptTokens: number;
  /** Niveau de sensibilité du dossier — informational pour V1. */
  sensitivity?: "low" | "medium" | "high" | "max";
  /** Hint : "chat" | "long_doc" | "legal_analysis". */
  taskHint?: "chat" | "long_doc" | "legal_analysis";
  /** Liste de slugs de modèles déjà installés sur la machine. */
  installedModels: readonly string[];
}

export interface SelectionResult {
  model: LocalModel;
  /** Raison résumée de la sélection (à logguer dans audit_log). */
  reason: string;
}

export interface OllamaMessage {
  role: "system" | "user" | "assistant";
  content: string;
  /**
   * Base64-encoded images (no `data:` prefix) for vision models — forwarded
   * verbatim to Ollama's /api/chat `images` field. Ignored by text models.
   */
  images?: readonly string[];
}

export interface OllamaChatOptions {
  model: string;
  messages: readonly OllamaMessage[];
  stream?: boolean;
  /** Durée pendant laquelle Ollama garde le modèle chargé en RAM (ex. "30m", -1 = toujours). */
  keep_alive?: string | number;
  options?: {
    temperature?: number;
    top_p?: number;
    num_ctx?: number;
  };
}

export interface OllamaChatResponse {
  message: { role: "assistant"; content: string };
  done: boolean;
  /** Motif de fin : « stop » = réponse complète, « length » = coupée. */
  done_reason?: string;
  total_duration?: number;
  eval_count?: number;
  prompt_eval_count?: number;
}

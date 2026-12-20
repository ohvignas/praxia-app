// Types & schémas Zod compatibles OpenAI API §17.
//
// On reste compatible AU NIVEAU DU CONTRAT, pas du wire format complet :
// tous les champs OpenAI rares (logprobs, tool_choice, response_format) sont
// passe-through ou ignorés en V1. Le drop-in test = SDK Python OpenAI →
// `base_url=praxia` doit fonctionner pour `chat.completions.create`,
// `embeddings.create`, `models.list`.
import { z } from "zod";

import { JurisdictionIdSchema } from "@praxia/legal-knowledge";

import type { PraxiaSource } from "./system-persona.js";

// Réexport : PraxiaSource a sa source de vérité unique dans system-persona.
export type { PraxiaSource } from "./system-persona.js";

/** Étape de progression de la « Recherche approfondie » (émise en SSE). */
export interface PraxiaResearchStep {
  index: number;
  label: string;
  status: "running" | "done";
}

// ---- /v1/chat/completions ----------------------------------------

export const OpenAiRole = z.enum(["system", "user", "assistant", "tool"]);

export const OpenAiMessage = z.object({
  role: OpenAiRole,
  content: z.string(),
  name: z.string().optional(),
});
export type OpenAiMessage = z.infer<typeof OpenAiMessage>;

export const ChatCompletionsRequest = z.object({
  model: z.string().min(1),
  messages: z.array(OpenAiMessage).min(1),
  temperature: z.number().min(0).max(2).optional(),
  top_p: z.number().min(0).max(1).optional(),
  max_tokens: z.number().int().positive().optional(),
  stream: z.boolean().optional(),
  user: z.string().optional(),
  praxia_case_id: z.string().min(1).optional(),
  /**
   * Juridiction du pack à interroger pour le chat « bibliothèque juridique »
   * (aucun dossier ouvert). Quand fourni sans `praxia_case_id`, la réponse est
   * ancrée dans le pack juridique installé pour cette juridiction (RAG legal).
   */
  praxia_jurisdiction_id: JurisdictionIdSchema.optional(),
  /** Active la boucle de recherche approfondie (multi-étapes) côté serveur. */
  praxia_deep_research: z.boolean().optional(),
  /**
   * Générations (synthèse, forces…) : lit toutes les pièces du dossier en entier
   * (dans un budget de jetons) au lieu de quelques extraits retrouvés par recherche.
   */
  praxia_whole_case: z.boolean().optional(),
  /**
   * Base64 image data URLs attached to the latest user message. When present,
   * the chat is routed to the local vision model. Capped to keep payloads sane.
   */
  praxia_images: z.array(z.string().min(1)).max(4).optional(),
});
export type ChatCompletionsRequest = z.infer<typeof ChatCompletionsRequest>;

export interface ChatCompletionsResponse {
  id: string;
  object: "chat.completion";
  created: number;
  model: string;
  choices: Array<{
    index: number;
    message: { role: "assistant"; content: string };
    finish_reason: "stop" | "length" | "content_filter";
  }>;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  /** Extension Praxia : sources citées dans la réponse (ignoré par clients OpenAI standard). */
  praxia_sources?: PraxiaSource[];
}

/** Chunk SSE pour `stream: true` (format OpenAI + extensions Praxia). */
export interface ChatCompletionsChunk {
  id: string;
  object: "chat.completion.chunk";
  created: number;
  model: string;
  choices: Array<{
    index: number;
    delta: {
      role?: "assistant";
      content?: string;
      /** Extension Praxia : liste des sources (émise en tête de flux). */
      praxia_sources?: PraxiaSource[];
      /** Extension Praxia : étape de recherche approfondie. */
      praxia_step?: PraxiaResearchStep;
    };
    finish_reason: null | "stop" | "length" | "content_filter";
  }>;
}

// ---- /v1/embeddings ----------------------------------------------

export const EmbeddingsRequest = z.object({
  model: z.string().min(1),
  input: z.union([z.string(), z.array(z.string()).min(1)]),
  user: z.string().optional(),
});
export type EmbeddingsRequest = z.infer<typeof EmbeddingsRequest>;

export interface EmbeddingsResponse {
  object: "list";
  data: Array<{ object: "embedding"; index: number; embedding: number[] }>;
  model: string;
  usage: { prompt_tokens: number; total_tokens: number };
}

// ---- /v1/models --------------------------------------------------

export interface ModelsResponse {
  object: "list";
  data: Array<{
    id: string;
    object: "model";
    created: number;
    owned_by: string;
  }>;
}

// ---- erreurs OpenAI ----------------------------------------------

export interface OpenAiErrorResponse {
  error: {
    message: string;
    type: "invalid_request_error" | "authentication_error" | "permission_error" | "rate_limit_error" | "server_error";
    code?: string;
  };
}

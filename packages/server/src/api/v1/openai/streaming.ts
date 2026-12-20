// Helper SSE format OpenAI : `data: {json}\n\n` + terminé par `data: [DONE]\n\n`.
import type { ChatCompletionsChunk, PraxiaResearchStep, PraxiaSource } from "./openai-types.js";

/** Sérialise un chunk en ligne SSE. */
export function formatSseChunk(chunk: ChatCompletionsChunk): string {
  return `data: ${JSON.stringify(chunk)}\n\n`;
}

/** Ligne de fin de stream OpenAI. */
export const SSE_DONE = "data: [DONE]\n\n";

/** Chunk SSE portant la liste des sources (émis en tête de flux, façon Perplexity). */
export function sseSourcesChunk(id: string, model: string, sources: PraxiaSource[]): string {
  const chunk: ChatCompletionsChunk = {
    id,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta: { praxia_sources: sources }, finish_reason: null }],
  };
  return formatSseChunk(chunk);
}

/** Chunk SSE portant une étape de recherche approfondie. */
export function sseStepChunk(id: string, model: string, step: PraxiaResearchStep): string {
  const chunk: ChatCompletionsChunk = {
    id,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta: { praxia_step: step }, finish_reason: null }],
  };
  return formatSseChunk(chunk);
}

/**
 * Étape d'activité de l'assistant (affichée comme un fil "ce que fait l'IA"
 * façon Claude/ChatGPT). Émise comme événement SSE séparé, ignoré par les
 * clients OpenAI standards (pas de `choices`).
 */
export interface PraxiaActivityStatus {
  phase: "search" | "read" | "analyze" | "generate";
  label: string;
  /** Détail optionnel : noms de pièces consultées, etc. */
  detail?: string[];
}

export function formatStatusEvent(status: PraxiaActivityStatus): string {
  return `data: ${JSON.stringify({ praxia_status: status })}\n\n`;
}

/**
 * Préfixe le flux de réponse par des événements d'activité, espacés dans le
 * temps pour donner l'effet "motion" (les étapes apparaissent une à une) façon
 * Claude/ChatGPT, avant que la réponse ne s'écrive.
 */
export async function* sseWithActivity(
  statuses: readonly PraxiaActivityStatus[],
  id: string,
  model: string,
  fullText: string,
  stepDelayMs = 350,
): AsyncGenerator<string> {
  for (const status of statuses) {
    yield formatStatusEvent(status);
    await new Promise((resolve) => setTimeout(resolve, stepDelayMs));
  }
  for (const chunk of sseFromCompleteResponse(id, model, fullText)) yield chunk;
}

function contentChunk(
  id: string,
  model: string,
  delta: ChatCompletionsChunk["choices"][number]["delta"],
  finish: ChatCompletionsChunk["choices"][number]["finish_reason"] = null,
): string {
  return formatSseChunk({
    id,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
}

/** Chunk d'ouverture d'un vrai flux (rôle assistant). */
export function sseRoleChunk(id: string, model: string): string {
  return contentChunk(id, model, { role: "assistant", content: "" });
}

/** Chunk portant un delta de texte réellement produit par le modèle. */
export function sseDeltaChunk(id: string, model: string, text: string): string {
  return contentChunk(id, model, { content: text });
}

/** Chunks de fin d'un flux terminé : `length` signale au client un texte coupé avant la fin. */
export function* sseStopChunks(id: string, model: string, finish: "stop" | "length" | "content_filter" = "stop"): Generator<string> {
  yield contentChunk(id, model, {}, finish);
  yield SSE_DONE;
}

/**
 * Événement d'erreur en cours de flux : le client le lit comme un échec (pas de [DONE],
 * donc jamais pris pour une réponse complète).
 */
export function sseErrorEvent(message: string): string {
  return `data: ${JSON.stringify({ praxia_error: message })}\n\n`;
}

/** Itère un texte complet en chunks de N caractères pour simuler du streaming. */
export function* chunkText(text: string, charsPerChunk = 32): Generator<string> {
  for (let i = 0; i < text.length; i += charsPerChunk) {
    yield text.slice(i, i + charsPerChunk);
  }
}

/**
 * Génère le flux SSE complet OpenAI à partir d'une réponse texte.
 * @param id ID conversation (réutilisé pour tous les chunks)
 * @param model nom modèle
 * @param fullText texte complet de la réponse (non-streaming → re-tronçonné)
 */
export function* sseFromCompleteResponse(
  id: string,
  model: string,
  fullText: string,
): Generator<string> {
  const created = Math.floor(Date.now() / 1000);
  // 1. chunk de rôle initial
  const roleChunk: ChatCompletionsChunk = {
    id,
    object: "chat.completion.chunk",
    created,
    model,
    choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }],
  };
  yield formatSseChunk(roleChunk);
  // 2. chunks de contenu
  for (const slice of chunkText(fullText)) {
    const c: ChatCompletionsChunk = {
      id,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta: { content: slice }, finish_reason: null }],
    };
    yield formatSseChunk(c);
  }
  // 3. chunk final
  const end: ChatCompletionsChunk = {
    id,
    object: "chat.completion.chunk",
    created,
    model,
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
  };
  yield formatSseChunk(end);
  yield SSE_DONE;
}

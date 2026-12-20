// Contextual retrieval (opt-in) : avant indexation, chaque chunk reçoit une
// phrase de contexte produite par le LLM local — « d'où vient cet extrait » —
// préfixée UNIQUEMENT sur le texte indexé (FTS5 + embedding, via `indexText`).
// Le texte original (`text`) reste intact pour l'affichage et les snippets.
// Jamais bloquant : échec ou timeout LLM → le chunk part sans préfixe.

import type { OllamaMessage } from "@praxia/model-selector";
import type { PraxiaDocumentChunk } from "./document-model.js";

/** Sous-ensemble structurel de ServerLlmClient — facilite les fakes en test. */
export interface ContextualizerLlm {
  chat(input: {
    model: string;
    messages: readonly OllamaMessage[];
  }): Promise<{ message: { role: "assistant"; content: string }; done: boolean }>;
}

/** Timeout par chunk : au-delà, le chunk part sans préfixe (jamais bloquant). */
const DEFAULT_TIMEOUT_MS = 10_000;
/** Appels LLM simultanés (coût 1 appel/chunk — on borne pour ne pas saturer Ollama). */
const MAX_CONCURRENCY = 2;
/** Longueur max de la phrase de contexte conservée dans le préfixe. */
const MAX_CONTEXT_CHARS = 300;

export async function contextualizeChunks(
  llm: ContextualizerLlm,
  docTitle: string,
  chunks: PraxiaDocumentChunk[],
  options?: { timeoutMs?: number },
): Promise<PraxiaDocumentChunk[]> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const out = new Array<PraxiaDocumentChunk>(chunks.length);
  let next = 0;
  // Modèle de conversation local absent (« not found ») : inutile de le réessayer
  // sur chaque chunk, les suivants partent directement sans préfixe.
  const state = { modelMissing: false };

  // Concurrence bornée : MAX_CONCURRENCY boucles qui piochent dans la file.
  async function workerLoop(): Promise<void> {
    while (next < chunks.length) {
      const i = next++;
      out[i] = state.modelMissing
        ? chunks[i]!
        : await contextualizeOne(llm, docTitle, chunks[i]!, timeoutMs, state);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(MAX_CONCURRENCY, chunks.length) }, () => workerLoop()),
  );
  return out;
}

async function contextualizeOne(
  llm: ContextualizerLlm,
  docTitle: string,
  chunk: PraxiaDocumentChunk,
  timeoutMs: number,
  state: { modelMissing: boolean },
): Promise<PraxiaDocumentChunk> {
  try {
    const prompt = [
      "Décris en une phrase d'où vient cet extrait (document, section), pour aider une recherche.",
      `Document: ${docTitle}.`,
      `Section: ${chunk.headingPath.join(" > ")}.`,
      `Début: ${chunk.text.slice(0, 300)}`,
    ].join(" ");

    const response = await withTimeout(
      llm.chat({ model: "praxia-local", messages: [{ role: "user", content: prompt }] }),
      timeoutMs,
    );

    const sentence = sanitizeSentence(response.message.content);
    if (!sentence) return chunk;
    return { ...chunk, indexText: `[Contexte: ${sentence}]\n${chunk.text}` };
  } catch (error) {
    // Échec ou timeout LLM → chunk sans préfixe, l'ingestion continue.
    if (error instanceof Error && /not found/i.test(error.message)) state.modelMissing = true;
    return chunk;
  }
}

/** Aplatit la réponse LLM en une phrase compacte (pas de retours à la ligne). */
function sanitizeSentence(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_CONTEXT_CHARS).trim();
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("contextualizer timeout")), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

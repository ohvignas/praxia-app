import { resolveBridge } from "./client";

export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

/** Source citée (miroir du type serveur PraxiaSource). */
export interface PraxiaSource {
  n: number;
  type: "document" | "legal";
  label: string;
  /** Pièce : identifiant du document (rend la citation cliquable). */
  documentId?: string;
  page?: string;
  url?: string;
  snippet: string;
  score: number;
}

/** Étape de recherche approfondie (miroir du type serveur PraxiaResearchStep). */
export interface PraxiaResearchStep {
  index: number;
  label: string;
  status: "running" | "done";
}

export interface ChatRequest {
  model: string;
  messages: readonly ChatMessage[];
  stream?: boolean;
  temperature?: number;
  max_tokens?: number;
  /**
   * When set, the server grounds the completion in the case's indexed
   * documents (RAG) and injects them as system context. Same field the
   * case Assistant relies on for document-aware answers.
   */
  praxia_case_id?: string;
  /** Active la boucle de recherche approfondie côté serveur. */
  praxia_deep_research?: boolean;
  /**
   * Générations (synthèse, forces…) : le serveur lit toutes les pièces du dossier
   * en entier (dans un budget) au lieu de quelques extraits.
   */
  praxia_whole_case?: boolean;
  /**
   * Base64 image data URLs attached to the latest user message. When present,
   * the server routes the chat to the local vision model.
   */
  praxia_images?: readonly string[];
}

export interface ChatCompletionChunk {
  id: string;
  object: "chat.completion.chunk";
  created: number;
  model: string;
  choices: Array<{
    index: number;
    delta: {
      role?: ChatRole;
      content?: string;
      praxia_sources?: PraxiaSource[];
      praxia_step?: PraxiaResearchStep;
    };
    finish_reason: null | "stop" | "length" | "content_filter" | (string & {});
  }>;
}

export interface StreamChatHandle {
  /** AbortController exposed so callers can cancel mid-stream. */
  abort: () => void;
  /** Promise resolves when the stream is fully consumed (or rejects on error / abort). */
  done: Promise<void>;
}

/** Activity step ("what the assistant is doing") streamed before the answer. */
export interface ChatActivityStatus {
  phase: "search" | "read" | "analyze" | "generate";
  label: string;
  detail?: string[];
}

export interface StreamChatEnd {
  truncated: boolean;
}

export interface StreamChatCallbacks {
  /** Called with the incremental text delta extracted from each chunk. */
  onDelta: (textDelta: string) => void;
  /** Called for each activity event (search/read/analyze/generate). */
  onStatus?: (status: ChatActivityStatus) => void;
  /**
   * Called once when the stream ends (finish_reason !== null or [DONE]). `truncated` : la réponse n'est pas
   * complète (tout motif autre que « stop ») — jamais à présenter ni enregistrer comme terminée. Un [DONE] sans
   * motif est une fin explicite, donc complète.
   */
  onComplete?: (end?: StreamChatEnd) => void;
  /** Called on abort or transport error. */
  onError?: (err: Error) => void;
  /** Called with the cited sources (émises en tête de flux). */
  onSources?: (sources: PraxiaSource[]) => void;
  /** Called for each deep-research step. */
  onStep?: (step: PraxiaResearchStep) => void;
}

const GENERIC_FAILURE = "L'assistant n'a pas pu répondre.";

/** Message d'erreur du serveur (`{ error: { message } }`), déjà en français ; sinon un texte générique. */
async function failureFromResponse(res: Response): Promise<Error> {
  try {
    const body = (await res.json()) as { error?: { message?: unknown } } | null;
    const message = body?.error?.message;
    if (typeof message === "string" && message.trim()) return new Error(message);
  } catch {
    // corps absent ou non JSON
  }
  return new Error(GENERIC_FAILURE);
}

/** Erreurs du navigateur (réseau coupé, arrêt) traduites pour l'avocat. */
function toFrenchError(err: unknown): Error {
  if (err instanceof DOMException && err.name === "AbortError") return new Error("La génération a été arrêtée.");
  if (err instanceof TypeError) return new Error("L'assistant est injoignable. Quittez puis rouvrez Praxia.");
  return err instanceof Error ? err : new Error(GENERIC_FAILURE);
}

export function streamChat(req: ChatRequest, cb: StreamChatCallbacks): StreamChatHandle {
  const controller = new AbortController();
  const done = (async () => {
    const { baseUrl, token } = await resolveBridge();
    const res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Accept: "text/event-stream",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ...req, stream: true }),
    });
    if (!res.ok) throw await failureFromResponse(res);
    if (!res.body) throw new Error(GENERIC_FAILURE);

    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    try {
      while (true) {
        const { value, done: streamDone } = await reader.read();
        if (streamDone) break;
        buffer += decoder.decode(value, { stream: true });

        // Process complete SSE events (delimited by blank line).
        let sepIndex: number;
        while ((sepIndex = buffer.indexOf("\n\n")) !== -1) {
          const rawEvent = buffer.slice(0, sepIndex);
          buffer = buffer.slice(sepIndex + 2);
          for (const line of rawEvent.split("\n")) {
            if (!line.startsWith("data:")) continue;
            const payload = line.slice("data:".length).trim();
            if (payload === "[DONE]") {
              // [DONE] sans motif de fin préalable : fin explicite du serveur, la réponse est complète.
              cb.onComplete?.({ truncated: false });
              return;
            }
            try {
              const parsed = JSON.parse(payload) as
                | ChatCompletionChunk
                | { praxia_status: ChatActivityStatus }
                | { praxia_error: string };
              if ("praxia_error" in parsed) {
                // Flux coupé côté serveur : message déjà en français, jamais pris pour une fin normale.
                cb.onError?.(new Error(parsed.praxia_error));
                return;
              }
              if ("praxia_status" in parsed) {
                cb.onStatus?.(parsed.praxia_status);
                continue;
              }
              const chunk = parsed;
              const choice = chunk.choices?.[0];
              if (choice?.delta?.praxia_sources) cb.onSources?.(choice.delta.praxia_sources);
              if (choice?.delta?.praxia_step) cb.onStep?.(choice.delta.praxia_step);
              const delta = choice?.delta?.content;
              if (typeof delta === "string" && delta.length > 0) cb.onDelta(delta);
              if (choice && choice.finish_reason !== null && choice.finish_reason !== undefined) {
                // Seul « stop » est une fin normale : « length », « content_filter » ou tout autre motif = texte incomplet.
                cb.onComplete?.({ truncated: choice.finish_reason !== "stop" });
                return;
              }
            } catch {
              // Tolerate malformed event — skip.
            }
          }
        }
      }
    } catch (err) {
      // L'erreur est signalée via onError puis on sort (return) : ne pas relancer
      // (sinon `done.catch` rappellerait onError) et ne pas tomber dans le flush
      // final (qui appellerait onComplete après une erreur).
      cb.onError?.(toFrenchError(err));
      return;
    }

    // Flush any trailing event not followed by a blank line (server omitted final \n\n).
    if (buffer.startsWith("data:")) {
      const payload = buffer.slice("data:".length).trim();
      // [DONE] final : fin explicite. Dernier événement sans [DONE] : complet seulement s'il porte « stop ».
      let truncated = payload !== "[DONE]";
      if (payload && payload !== "[DONE]") {
        try {
          const chunk = JSON.parse(payload) as ChatCompletionChunk;
          const delta = chunk.choices?.[0]?.delta?.content;
          if (typeof delta === "string" && delta.length > 0) cb.onDelta(delta);
          truncated = chunk.choices?.[0]?.finish_reason !== "stop";
        } catch {
          // Tolerate malformed trailing event.
        }
      }
      cb.onComplete?.({ truncated });
      return;
    }
    // Flux terminé sans [DONE] ni finish_reason : réponse coupée, pas une réponse complète.
    cb.onError?.(new Error("La réponse a été interrompue avant la fin."));
  })();

  done.catch((err) => cb.onError?.(toFrenchError(err)));

  return {
    abort: () => controller.abort(),
    done,
  };
}

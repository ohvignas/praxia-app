// Wrapper minimal du client HTTP Ollama (par défaut http://127.0.0.1:11434).
// On évite la dep officielle `ollama` (qui traîne d'autres deps) — fetch suffit.
import type {
  OllamaChatOptions,
  OllamaChatResponse,
  OllamaMessage,
} from "./types.js";

const DEFAULT_BASE_URL = "http://127.0.0.1:11434";

export interface OllamaClientOptions {
  baseUrl?: string;
  /** AbortSignal pour timeout / cancel. */
  signal?: AbortSignal;
}

export class OllamaError extends Error {
  constructor(message: string) {
    super(`[ollama] ${message}`);
    this.name = "OllamaError";
  }
}

/** Fin d'un flux de chat. Seul `stop` est une fin normale : `length` = texte coupé, `error` = motif inconnu. */
export interface ChatStreamEnd {
  finishReason: "stop" | "length" | "error";
}

export class OllamaClient {
  private readonly baseUrl: string;

  constructor(options: OllamaClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  }

  // Toutes les requêtes : `redirect: "error"`. Ollama local ne redirige jamais ; une redirection enverrait la
  // question (et les pièces du dossier) à l'adresse choisie par celui qui répond sur le port.

  /** Liste les modèles installés localement. */
  async list(): Promise<{ name: string; size: number }[]> {
    const res = await fetch(`${this.baseUrl}/api/tags`, { redirect: "error" });
    if (!res.ok) throw new OllamaError(`list failed: HTTP ${res.status}`);
    const json = (await res.json()) as {
      models?: { name: string; size: number }[];
    };
    return json.models ?? [];
  }

  /** Démarre un pull du modèle (non streaming pour V1 — bloque jusqu'à fin). */
  async pull(model: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/pull`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      redirect: "error",
      body: JSON.stringify({ name: model, stream: false }),
    });
    if (!res.ok) throw new OllamaError(`pull failed: HTTP ${res.status}`);
  }

  /** Supprime un modèle local. */
  async delete(model: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/delete`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      redirect: "error",
      body: JSON.stringify({ name: model }),
    });
    if (!res.ok) throw new OllamaError(`delete failed: HTTP ${res.status}`);
  }

  /**
   * Chat non-streaming. Pour le flux, voir `chatStream`.
   * `signal` : coupe la requête (« Arrêter ») ; Ollama arrête la génération quand la connexion se ferme. Un signal
   * glissé dans les options est pris aussi, et n'est jamais recopié dans le corps JSON.
   */
  async chat(options: OllamaChatOptions, init: { signal?: AbortSignal } = {}): Promise<OllamaChatResponse> {
    const { signal: optionSignal, ...body } = options as OllamaChatOptions & { signal?: AbortSignal };
    const signal = init.signal ?? optionSignal;
    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      redirect: "error",
      // keep_alive: model unloaded 2 min after the last call (a 16 GB Mac lagged with 30 min).
      body: JSON.stringify({ keep_alive: "2m", ...body, stream: false }),
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) throw new OllamaError(`chat failed: HTTP ${res.status}`);
    return (await res.json()) as OllamaChatResponse;
  }

  /**
   * Chat en flux : émet chaque delta de `message.content` dès qu'Ollama le produit
   * (NDJSON de /api/chat, `stream: true`). Lève OllamaError si le flux est coupé
   * avant le message final `done: true` — jamais de texte partiel présenté comme complet.
   * Valeur de retour du générateur : le motif de fin (`length` = texte coupé par la limite
   * de longueur ou de contexte, à ne jamais présenter comme une réponse terminée).
   */
  async *chatStream(
    options: OllamaChatOptions,
    /** `signal` : coupe la requête (« Arrêter ») ; Ollama arrête la génération quand la connexion se ferme. */
    init: { signal?: AbortSignal } = {},
  ): AsyncGenerator<string, ChatStreamEnd> {
    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      redirect: "error",
      body: JSON.stringify({ keep_alive: "2m", ...options, stream: true }),
      ...(init.signal ? { signal: init.signal } : {}),
    });
    if (!res.ok) throw new OllamaError(`chat failed: HTTP ${res.status}`);
    if (!res.body) throw new OllamaError("chat stream has no body");

    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let finished = false;
    let finishReason: ChatStreamEnd["finishReason"] = "stop";
    const parseLine = (line: string): string | null => {
      if (line.trim().length === 0) return null;
      const json = JSON.parse(line) as {
        message?: { content?: string };
        done?: boolean;
        done_reason?: string;
        error?: string;
      };
      if (json.error) throw new OllamaError(json.error);
      if (json.done === true) {
        finished = true;
        // `done: true` est le signal de fin d'Ollama : sans `done_reason` (anciennes versions), c'est une fin normale.
        // Un motif inconnu n'est jamais pris pour une fin normale.
        const reason = json.done_reason ?? "stop";
        finishReason = reason === "stop" || reason === "length" ? reason : "error";
      }
      const delta = json.message?.content;
      return typeof delta === "string" && delta.length > 0 ? delta : null;
    };
    try {
      while (true) {
        const { value, done } = (await reader.read()) as { value?: Uint8Array; done: boolean };
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) !== -1) {
          const delta = parseLine(buffer.slice(0, nl));
          buffer = buffer.slice(nl + 1);
          if (delta !== null) yield delta;
        }
      }
    } finally {
      // Lecture interrompue (le client ne lit plus, erreur) : la réponse est fermée, Ollama arrête de générer.
      if (!finished) void reader.cancel().catch(() => undefined);
    }
    const last = parseLine(buffer);
    if (last !== null) yield last;
    if (!finished) throw new OllamaError("chat stream ended before completion");
    return { finishReason };
  }

  /** Embeddings via le modèle d'embed (Nomic). */
  async embed(model: string, input: string | readonly string[]): Promise<number[][]> {
    const res = await fetch(`${this.baseUrl}/api/embed`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      redirect: "error",
      body: JSON.stringify({ model, input, keep_alive: "2m" }),
    });
    if (!res.ok) throw new OllamaError(`embed failed: HTTP ${res.status}`);
    const json = (await res.json()) as { embeddings: number[][] };
    return json.embeddings;
  }
}

/** Helper : convertit un AuditEntryInput-style array en OllamaMessage[]. */
export function asMessages(
  systemPrompt: string | null,
  userPrompt: string,
): readonly OllamaMessage[] {
  return systemPrompt
    ? [{ role: "system", content: systemPrompt }, { role: "user", content: userPrompt }]
    : [{ role: "user", content: userPrompt }];
}

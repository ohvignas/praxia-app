// Adaptateur ServerLlmClient -> Ollama direct (aucun serveur LLM tiers).
// Permet au chat / aux conclusions / à l'assistant de tourner en 100 % local
// dès qu'Ollama est lancé (http://127.0.0.1:11434), modèle réel configurable.
import { OllamaClient } from "@praxia/model-selector";
import type { OllamaChatResponse, OllamaMessage } from "@praxia/model-selector";
import type { ServerLlmClient } from "../api/v1/openai/handler-context.js";

export interface OllamaLlmClientOptions {
  baseUrl: string;
  /** Modèle de chat Ollama réel (ex. "gemma4:e4b"). Le `model` logique de la requête est ignoré. */
  chatModel: string;
  /** Modèle d'embeddings (ex. "bge-m3"). */
  embedModel: string;
  /** Fenêtre de contexte (tokens). Modérée = KV cache plus petite = plus rapide / moins de RAM. */
  numCtx?: number;
  /** Durée en RAM après la dernière requête. Défaut "2m" : un Mac 16 Go ramait avec "30m". -1 = toujours. */
  keepAlive?: string | number;
  /** Modèle vision réel (ex. "llama3.2-vision"). Utilisé dès qu'un message porte des images. */
  visionModel?: string;
}

export class OllamaLlmClient implements ServerLlmClient {
  private readonly client: OllamaClient;
  private readonly chatModel: string;
  private readonly embedModel: string;
  private readonly numCtx: number;
  private readonly keepAlive: string | number;
  private readonly visionModel: string | undefined;

  constructor(options: OllamaLlmClientOptions) {
    this.client = new OllamaClient({ baseUrl: options.baseUrl });
    this.chatModel = options.chatModel;
    this.embedModel = options.embedModel;
    this.numCtx = options.numCtx ?? (Number(process.env.OLLAMA_NUM_CTX) || 8192);
    this.keepAlive = options.keepAlive ?? (process.env.OLLAMA_KEEP_ALIVE?.trim() || "2m");
    this.visionModel = options.visionModel;
  }

  chat(input: {
    model: string;
    messages: readonly OllamaMessage[];
    workspaceSlug?: string;
    /** « Arrêter » : coupe la requête vers Ollama (qui arrête la génération à la fermeture de la connexion). */
    signal?: AbortSignal;
  }): Promise<OllamaChatResponse> {
    // On force le modèle réel local : le `model` logique ("praxia-local") n'existe pas dans Ollama.
    // Dès qu'un message porte une image, on route vers le modèle vision (si configuré).
    // keep_alive garde le modèle chaud ; num_ctx modéré accélère et limite la RAM (16 Go).
    const hasImages = input.messages.some((m) => m.images && m.images.length > 0);
    const model = hasImages && this.visionModel ? this.visionModel : this.chatModel;
    return this.client.chat(
      {
        model,
        messages: input.messages,
        keep_alive: this.keepAlive,
        options: { num_ctx: this.numCtx },
      },
      input.signal ? { signal: input.signal } : {},
    );
  }

  chatStream(input: {
    model: string;
    messages: readonly OllamaMessage[];
    workspaceSlug?: string;
    signal?: AbortSignal;
  }): AsyncIterable<string> {
    const hasImages = input.messages.some((m) => m.images && m.images.length > 0);
    const model = hasImages && this.visionModel ? this.visionModel : this.chatModel;
    return this.client.chatStream(
      {
        model,
        messages: input.messages,
        keep_alive: this.keepAlive,
        options: { num_ctx: this.numCtx },
      },
      input.signal ? { signal: input.signal } : {},
    );
  }

  async embed(input: { model: string; input: string }): Promise<{ embedding: number[] }> {
    const embeddings = await this.client.embed(this.embedModel, input.input);
    const first = embeddings[0];
    if (!first) throw new Error("ollama embed returned no vector");
    return { embedding: first };
  }

  listModels(): Promise<Array<{ name: string; size?: number }>> {
    return this.client.list();
  }
}

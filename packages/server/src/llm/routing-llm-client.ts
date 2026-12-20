// Aiguillage du client LLM serveur : le CHAT suit le moteur résolu (local Ollama ou en
// ligne OpenRouter, cf. resolveChatBackend) à chaque appel ; les EMBEDDINGS et la liste
// des modèles restent TOUJOURS locaux (bge-m3) — la recherche dans les pièces ne sort jamais.
import type { OllamaChatResponse, OllamaMessage, OnlineProviderRef } from "@praxia/model-selector";
import type { LlmStreamEnd, OnlineChatOptions, ServerLlmClient } from "../api/v1/openai/handler-context.js";
import type { ChatBackend, OnlineChatBackend } from "./chat-backend.js";
import { OpenAiCompatLlmClient } from "./openai-compat-llm-client.js";

export interface RoutingLlmClientOptions {
  local: ServerLlmClient;
  resolve: () => ChatBackend;
  /** Proxy Premium du desktop actif et consenti (cf. premium-egress.ts). Absent → jamais. */
  premiumEgress?: () => boolean;
  /** Lit la fenêtre du modèle en ligne chez le fournisseur (cache) ; ne lève pas. Absent → aucune lecture. */
  prepareOnline?: (backend: OnlineChatBackend) => Promise<void>;
  /** Tests uniquement : fabrique du client en ligne. */
  makeOnline?: (backend: OnlineChatBackend) => Pick<OpenAiCompatLlmClient, "chat" | "chatStream">;
}

type ChatInput = {
  model: string;
  messages: ReadonlyArray<OllamaMessage & { parts?: readonly string[] }>;
  workspaceSlug?: string;
  signal?: AbortSignal;
  online?: OnlineChatOptions;
};

export class RoutingLlmClient implements ServerLlmClient {
  private readonly makeOnline: NonNullable<RoutingLlmClientOptions["makeOnline"]>;

  constructor(private readonly options: RoutingLlmClientOptions) {
    this.makeOnline =
      options.makeOnline ??
      ((b) => new OpenAiCompatLlmClient({ providerId: b.providerId, baseUrl: b.baseUrl, apiKey: b.apiKey, modelId: b.modelId }));
  }

  /** Fenêtre de contexte du moteur courant (budgets « affaire entière », compaction). */
  contextWindow(): number {
    return this.options.resolve().numCtx;
  }

  /** À attendre avant de calculer un budget : la fenêtre du modèle en ligne est alors connue si elle est lisible. */
  async prepareContextWindow(): Promise<void> {
    const backend = this.options.resolve();
    if (backend.kind === "online") await this.options.prepareOnline?.(backend);
  }

  /** Où partira le prochain appel de chat sans image (journal d'audit). */
  routingDecision(): "local" | "online" {
    return this.options.resolve().kind;
  }

  /** Fournisseur (fiche) du prochain appel en ligne, pour la raison de l'audit ; null en local. */
  routingProvider(): OnlineProviderRef | null {
    const backend = this.options.resolve();
    return backend.kind === "online" ? backend.providerId : null;
  }

  /** Le chat « local » part en réalité au portail Premium (proxy du desktop, consentement donné). */
  premiumEgress(): boolean {
    return this.options.resolve().kind === "local" && (this.options.premiumEgress?.() ?? false);
  }

  // Les requêtes avec images restent locales (modèle de vision local ; la liste blanche en ligne est texte).
  private onlineFor(input: ChatInput): OnlineChatBackend | null {
    if (input.messages.some((m) => (m.images?.length ?? 0) > 0)) return null;
    const backend = this.options.resolve();
    if (backend.kind === "local") return null;
    if (backend.kind === "online") return backend;
    // Type absent ou inconnu : ni le client local (en clair), ni un envoi deviné.
    throw new Error(`type de moteur inconnu (${String((backend as { kind?: unknown }).kind)}) : « local » ou « online » attendu`);
  }

  chat(input: ChatInput): Promise<OllamaChatResponse> {
    const online = this.onlineFor(input);
    if (online) return this.makeOnline(online).chat(input);
    return this.options.local.chat(input);
  }

  chatStream(input: ChatInput): AsyncIterable<string> {
    const online = this.onlineFor(input);
    if (online) return this.makeOnline(online).chatStream(input);
    if (this.options.local.chatStream) return this.options.local.chatStream(input);
    const local = this.options.local;
    // Réponse complète d'Ollama (pas de flux) : elle est finie quand `chat` rend la main.
    return (async function* (): AsyncGenerator<string, LlmStreamEnd> {
      yield (await local.chat(input)).message.content;
      return { finishReason: "stop" };
    })();
  }

  embed(input: { model: string; input: string }): Promise<{ embedding: number[] }> {
    return this.options.local.embed(input);
  }

  listModels(): Promise<Array<{ name: string; size?: number }>> {
    return this.options.local.listModels();
  }
}

// Client de chat OpenAI-compatible (mode « Modèle en ligne », OpenRouter) exposé sous
// l'interface ServerLlmClient : utilisé par les analyses / synthèse / conclusions et la
// compaction quand le cabinet a choisi le mode en ligne. Les embeddings ne passent
// JAMAIS par ici (cf. RoutingLlmClient : toujours locaux).
import { onlineProviderPolicy, type OllamaChatResponse, type OllamaMessage, type OnlineProviderRef } from "@praxia/model-selector";
import { OnlinePseudonymizationError, withPseudonymizedFetch } from "./online-pseudonymizer.js";
import type { LlmStreamEnd, OnlineChatOptions } from "../api/v1/openai/handler-context.js";
import { acceptsReasoningEffort, withOnlineTimeout, withOnlinePolicy } from "./openrouter.js";

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export interface OpenAiCompatLlmClientOptions {
  /** Fiche du fournisseur : elle seule décide de la politique envoyée (jamais l'URL). */
  providerId: OnlineProviderRef;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  /** Tests uniquement. */
  fetch?: FetchFn;
}

/**
 * Erreur HTTP du fournisseur : statut seul, pour les messages français. Le message du fournisseur n'est jamais
 * repris (un 401 d'OpenAI recopie un fragment de la clé) : rien à masquer dans les journaux.
 */
export class OnlineModelHttpError extends Error {
  constructor(readonly statusCode: number) {
    super(`Modèle en ligne : HTTP ${statusCode}`);
    this.name = "OnlineModelHttpError";
  }
}

type OnlineMessage = OllamaMessage & { parts?: readonly string[] };

function toOpenAiMessage(m: OnlineMessage): Record<string, unknown> {
  if (m.parts) return { role: m.role, content: m.parts.map((text) => ({ type: "text", text })) };
  if (!m.images || m.images.length === 0) return { role: m.role, content: m.content };
  return {
    role: m.role,
    content: [
      { type: "text", text: m.content },
      ...m.images.map((b64) => ({ type: "image_url", image_url: { url: `data:image/png;base64,${b64}` } })),
    ],
  };
}

/** Corps d'erreur abandonné sans être lu (connexion libérée), statut seul conservé. */
async function httpError(res: Response): Promise<OnlineModelHttpError> {
  await res.body?.cancel().catch(() => undefined);
  return new OnlineModelHttpError(res.status);
}

export class OpenAiCompatLlmClient {
  private readonly fetchFn: FetchFn;
  private readonly network: FetchFn;
  private readonly baseUrl: string;

  constructor(private readonly options: OpenAiCompatLlmClientOptions) {
    // Fournisseur inconnu : erreur claire dès la construction, avant tout envoi.
    onlineProviderPolicy(options.providerId);
    // Toujours en ligne : messages pseudonymisés (mode strict), réponse réidentifiée (T12).
    this.network = withOnlineTimeout(options.fetch ?? ((url, init) => fetch(url, init)));
    this.fetchFn = withPseudonymizedFetch(options.providerId, this.network);
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
  }

  private async request(
    messages: readonly OnlineMessage[],
    stream: boolean,
    signal?: AbortSignal,
    online: OnlineChatOptions = {},
  ): Promise<Response> {
    const { providerId, modelId } = this.options;
    const policy = onlineProviderPolicy(providerId);
    const base = {
      model: modelId,
      messages: messages.map(toOpenAiMessage),
      stream,
      // OpenAI refuse `max_tokens` sur ses modèles récents.
      ...(online.maxTokens ? { [providerId === "openai" ? "max_completion_tokens" : "max_tokens"]: online.maxTokens } : {}),
      ...(online.reasoning && providerId === "openrouter" && acceptsReasoningEffort(modelId, online.reasoning)
        ? { reasoning: { effort: online.reasoning } }
        : {}),
    };
    const send = online.detectionCache
      ? withPseudonymizedFetch(providerId, this.network, { cache: online.detectionCache })
      : this.fetchFn;
    try {
      return await send(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.options.apiKey}`,
          ...(policy ? policy.headers : {}),
        },
        body: JSON.stringify(policy ? withOnlinePolicy(base, process.env, policy) : base),
        ...(signal ? { signal } : {}),
      });
    } catch (cause) {
      // Refus de pseudonymisation (T12) : rien n'est parti, l'erreur garde sa raison.
      if (cause instanceof OnlinePseudonymizationError) throw cause;
      // Arrêt demandé (« Arrêter ») : l'AbortError d'origine, pas une panne réseau.
      if (signal?.aborted) throw cause;
      // Réseau coupé / DNS : classé « modèle en ligne injoignable » (cf. agent-error.ts).
      throw new Error("Modèle en ligne : injoignable", { cause });
    }
  }

  async chat(input: {
    model: string;
    messages: readonly OnlineMessage[];
    signal?: AbortSignal;
    online?: OnlineChatOptions;
  }): Promise<OllamaChatResponse> {
    const res = await this.request(input.messages, false, input.signal, input.online);
    if (!res.ok) throw await httpError(res);
    const j = (await res.json()) as {
      choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const content = j.choices?.[0]?.message?.content;
    const reason = j.choices?.[0]?.finish_reason;
    return {
      message: { role: "assistant", content: typeof content === "string" ? content : "" },
      done: true,
      ...(typeof reason === "string" ? { done_reason: reason } : {}),
      ...(typeof j.usage?.prompt_tokens === "number" ? { prompt_eval_count: j.usage.prompt_tokens } : {}),
      ...(typeof j.usage?.completion_tokens === "number" ? { eval_count: j.usage.completion_tokens } : {}),
    };
  }

  /**
   * Valeur de retour : le motif de fin. `stop` est une fin normale, comme un [DONE] sans motif (fin explicite du
   * fournisseur) ; `length` et `content_filter` sont rapportés tels quels. Tout autre motif (`tool_calls` compris :
   * cette route n'envoie aucun outil) vaut `error`, de même qu'un flux fermé sans [DONE] ni motif.
   */
  async *chatStream(input: {
    model: string;
    messages: readonly OllamaMessage[];
    signal?: AbortSignal;
  }): AsyncGenerator<string, LlmStreamEnd> {
    const res = await this.request(input.messages, true, input.signal);
    if (!res.ok) throw await httpError(res);
    let reason: unknown;
    const end = (sawDone = false): LlmStreamEnd => {
      if (reason === undefined && sawDone) return { finishReason: "stop" };
      if (reason === "stop" || reason === "length" || reason === "content_filter") return { finishReason: reason };
      // Motif brut (court, sans contenu) gardé pour le journal : « absent » si le flux s'est fermé sans motif.
      return { finishReason: "error", rawReason: reason === undefined ? "absent" : typeof reason === "string" ? reason.slice(0, 40) : typeof reason };
    };
    // Corps fermé sans [DONE] parce que le client a arrêté : c'est un arrêt (AbortError), pas une fin sans motif.
    const unlessStopped = (): LlmStreamEnd => {
      if (input.signal?.aborted) throw input.signal.reason ?? new DOMException("This operation was aborted", "AbortError");
      return end();
    };
    if (!res.body) return unlessStopped();
    // Une ligne SSE : `done` sur [DONE], sinon le texte éventuel du fragment.
    const readLine = (raw: string): { done: true } | { delta: string | null } => {
      const line = raw.trim();
      // Lignes vides et commentaires SSE (« : OPENROUTER PROCESSING ») ignorés.
      if (!line.startsWith("data:")) return { delta: null };
      const data = line.slice(5).trim();
      if (data === "[DONE]") return { done: true };
      try {
        const j = JSON.parse(data) as {
          choices?: Array<{ delta?: { content?: unknown }; finish_reason?: unknown }>;
        };
        const finish = j.choices?.[0]?.finish_reason;
        if (finish !== null && finish !== undefined) reason = finish;
        const delta = j.choices?.[0]?.delta?.content;
        return { delta: typeof delta === "string" && delta.length > 0 ? delta : null };
      } catch {
        // Fragment illisible : ignoré.
        return { delta: null };
      }
    };
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const value of res.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const read = readLine(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
        if ("done" in read) return end(true);
        if (read.delta !== null) yield read.delta;
      }
    }
    // Dernier fragment sans saut de ligne final ([DONE] ou motif « stop ») : lu lui aussi.
    buffer += decoder.decode();
    const last = readLine(buffer);
    if ("done" in last) return end(true);
    if (last.delta !== null) yield last.delta;
    return unlessStopped();
  }
}

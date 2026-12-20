import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModelV3 } from "@ai-sdk/provider";
import { onlineProviderPolicy, type OnlineProviderRef } from "@praxia/model-selector";
import { withOnlineTimeout, withOnlinePolicy } from "../../../../llm/openrouter.js";
import type { ChatBackend } from "../../../../llm/chat-backend.js";
import { withPseudonymizedFetch, type PseudonymizedFetchOptions } from "../../../../llm/online-pseudonymizer.js";
import { isLoopbackUrl } from "../../../../llm/loopback-url.js";

interface AgentModelBase {
  /** Endpoint OpenAI-compatible (ex: http://127.0.0.1:11434/v1 pour Ollama). */
  baseUrl: string;
  /** Modèle tool-capable. Défaut via PRAXIA_AGENT_MODEL. */
  modelId: string;
  apiKey?: string;
  /** Tests uniquement : fetch injecté (aucun appel réseau réel). */
  fetch?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  /** Moteur en ligne : outils locaux (arguments réidentifiés) et cache de détection du fil. */
  pseudonymization?: Pick<PseudonymizedFetchOptions, "isLocalTool" | "cache" | "onMasked">;
}

/** Type du moteur obligatoire : c'est lui, et lui seul, qui décide du masquage. */
export type AgentModelConfig =
  | (AgentModelBase & { kind: "local" })
  | (AgentModelBase & { kind: "online"; providerId: OnlineProviderRef });

/** Config du modèle agent dérivée du moteur résolu (cf. llm/chat-backend.ts). */
export function agentModelConfigFor(backend: ChatBackend): AgentModelConfig {
  return backend.kind === "online"
    ? { kind: "online", providerId: backend.providerId, baseUrl: backend.baseUrl, modelId: backend.modelId, apiKey: backend.apiKey }
    : { kind: "local", baseUrl: backend.baseUrl, modelId: backend.modelId };
}

/**
 * Contrôles d'exécution (la config peut venir d'un objet non typé) : type de moteur connu, et un moteur « local »
 * n'a ni clé ni hôte distant — configuration contradictoire refusée plutôt que partie en clair.
 */
function assertAgentModelConfig(cfg: AgentModelConfig): void {
  const kind = (cfg as { kind?: unknown }).kind;
  if (kind !== "local" && kind !== "online") {
    throw new Error(`type de moteur inconnu (${String(kind)}) : « local » ou « online » attendu`);
  }
  if (kind === "local") {
    if (cfg.apiKey?.trim()) throw new Error("moteur local avec une clé d'API : configuration contradictoire refusée");
    if (!isLoopbackUrl(cfg.baseUrl)) throw new Error("moteur local hors boucle locale refusé");
  }
}

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

function localNoRedirectFetch(inner: FetchLike): FetchLike {
  return (input, init) => inner(input, { ...init, redirect: "error" });
}

export function createAgentModel(cfg: AgentModelConfig): LanguageModelV3 {
  assertAgentModelConfig(cfg);
  // Politique lue sur la fiche du fournisseur (OpenRouter : en-têtes génériques + zéro-rétention).
  const policy = cfg.kind === "online" ? onlineProviderPolicy(cfg.providerId) : null;
  const provider = createOpenAICompatible({
    name: "praxia-local",
    baseURL: cfg.baseUrl,
    // Ollama ignore la clé mais l'API OpenAI-compatible en exige une non vide.
    apiKey: cfg.apiKey?.trim() || "ollama",
    ...(policy
      ? { headers: { ...policy.headers }, transformRequestBody: (body) => withOnlinePolicy(body, process.env, policy) }
      : {}),
    // Tout moteur en ligne, quelle que soit la clé : hôte limité à celui du fournisseur de la fiche
    // active, messages pseudonymisés en mode strict (échec → aucun envoi), réponse réidentifiée sur
    // le Mac (T12), puis délai borné.
    ...(cfg.kind === "online"
      ? { fetch: withPseudonymizedFetch(
            cfg.providerId,
            withOnlineTimeout(cfg.fetch ?? ((input, init) => fetch(input, init))),
            cfg.pseudonymization,
          ) }
      : // Moteur local : une redirection n'est jamais suivie (elle enverrait la question à une autre adresse).
        { fetch: localNoRedirectFetch(cfg.fetch ?? ((input, init) => fetch(input, init))) }),
    // Ollama ne renvoie l'`usage` (prompt/completion tokens) en streaming QUE si la
    // requête porte `stream_options.include_usage` — sinon `totalUsage` reste vide et
    // la jauge de contexte afficherait 0. Ce flag l'active (cf. agent/route.ts).
    includeUsage: true,
  });
  return provider(cfg.modelId);
}

/**
 * Dérive l'endpoint OpenAI-compatible de l'agent depuis `OLLAMA_BASE_URL` — le port
 * que le desktop a RÉELLEMENT bindé pour son Ollama embarqué. Le desktop ne garantit
 * pas 11434 : si ce port est occupé (Ollama de l'utilisateur, ou un orphelin d'un
 * crash précédent), il part sur 11435/36/37 et passe `OLLAMA_BASE_URL` en conséquence.
 * Sans cette dérivation, l'agent hardcodait `11434` pendant que le modèle de chat vit
 * sur l'autre port → `model '<x>' not found` (chat cassé). Idempotent sur `/v1` : un
 * endpoint premium déjà suffixé n'est pas doublé. Vide → undefined (défaut local).
 */
export function agentBaseUrlFromOllama(ollamaBaseUrl: string | undefined): string | undefined {
  const trimmed = ollamaBaseUrl?.trim().replace(/\/+$/, "");
  if (!trimmed) return undefined;
  return /\/v1$/.test(trimmed) ? trimmed : `${trimmed}/v1`;
}

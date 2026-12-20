// Mode « Modèle en ligne (OpenRouter) » : constantes de sécurité partagées.
// - Hôte FIGÉ côté serveur : aucune URL saisie par l'utilisateur (pas de SSRF / exfiltration).
// - Liste blanche courte de modèles tool-capable (pas de saisie libre).
// - Zéro-rétention demandée à OpenRouter (`provider.data_collection = "deny"` + `zdr: true`) sur chaque requête :
//   OpenRouter n'achemine alors que vers des fournisseurs qui déclarent ne pas conserver/entraîner.
//   Limite : c'est une politique déclarée par les fournisseurs, pas une garantie technique vérifiable.

import { ONLINE_PROVIDERS, staticModelsFor, type OnlineProviderPolicy } from "@praxia/model-selector";
import { hasStandardHost, hostsForRequest } from "./online-context-window.js";

export const OPENROUTER_BASE_URL = ONLINE_PROVIDERS.openrouter.baseUrl;

/** En-têtes d'attribution OpenRouter (fiche du fournisseur) : génériques, sans aucune donnée utilisateur. */
export const OPENROUTER_HEADERS: Readonly<Record<string, string>> = ONLINE_PROVIDERS.openrouter.policy.headers;

const OPENROUTER_TABLE = staticModelsFor("openrouter");

export const DEFAULT_ONLINE_MODEL_ID: string = OPENROUTER_TABLE.defaultModelId ?? "qwen/qwen4-35b-a3b";

/**
 * Modèles autorisés : tool-capable ET servis par au moins un fournisseur zéro-rétention
 * (catalogue et liste zdr OpenRouter, 2026-12-06). Sans endpoint ZDR, `provider.zdr`
 * ferait échouer chaque requête : qwen3.8-flash a été retiré pour cette raison.
 * Source unique : la table OpenRouter de @praxia/model-selector (online-models.ts).
 */
export const ONLINE_MODELS: ReadonlyArray<{ id: string; label: string }> = OPENROUTER_TABLE.models.map(({ id, label }) => ({ id, label }));

export const ONLINE_MODEL_IDS: readonly string[] = ONLINE_MODELS.map((m) => m.id);

export function isAllowedOnlineModel(id: string): boolean {
  return ONLINE_MODEL_IDS.includes(id);
}

/** Délai maximal d'attente de la réponse du modèle en ligne (avant les premiers octets). */
export const ONLINE_REQUEST_TIMEOUT_MS = 120_000;

/**
 * Enveloppe un `fetch` : sans réponse du fournisseur après `ms`, la requête est abandonnée et
 * l'erreur est « Modèle en ligne : injoignable » (classée `online_unreachable`). Le délai ne court
 * que jusqu'à l'arrivée des en-têtes : un flux déjà commencé n'est pas coupé en pleine réponse.
 */
export function withOnlineTimeout<I>(
  inner: (input: I, init?: RequestInit) => Promise<Response>,
  ms: number = ONLINE_REQUEST_TIMEOUT_MS,
): (input: I, init?: RequestInit) => Promise<Response> {
  return async (input, init) => {
    const timeout = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      timeout.abort();
    }, ms);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout.signal]) : timeout.signal;
    try {
      // Aucune redirection suivie : elle enverrait la requête (masquée, mais avec la clé) à une autre adresse.
      return await inner(input, { ...init, redirect: "error", signal });
    } catch (cause) {
      if (timedOut) throw new Error("Modèle en ligne : injoignable (délai de réponse dépassé)", { cause });
      throw cause;
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * Fenêtre supposée quand celle du modèle est introuvable (ni lue chez le fournisseur, ni dans la table) : prudente,
 * et signalée « inconnue » à l'interface (`windowTokens: null`). Ne limite jamais un modèle dont la fenêtre est connue.
 */
export const DEFAULT_ONLINE_NUM_CTX = 65_536;

const REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh"] as const;
export type OnlineReasoningEffort = (typeof REASONING_EFFORTS)[number];

/**
 * Niveau de réflexion demandé au modèle en ligne, lu dans `PRAXIA_ONLINE_REASONING_EFFORT`
 * (essais : `low` / `medium`). Absent ou inconnu → undefined : défaut du modèle, inchangé.
 */
export function onlineReasoningEffort(env: NodeJS.ProcessEnv = process.env): OnlineReasoningEffort | undefined {
  const v = env.PRAXIA_ONLINE_REASONING_EFFORT?.trim().toLowerCase();
  return (REASONING_EFFORTS as readonly string[]).includes(v ?? "") ? (v as OnlineReasoningEffort) : undefined;
}

/** Niveau de réflexion accepté par le modèle d'après la table ; false si ses niveaux ne sont pas relevés. */
export function acceptsReasoningEffort(modelId: string, effort: OnlineReasoningEffort): boolean {
  return OPENROUTER_TABLE.models.find((m) => m.id === modelId)?.reasoningEfforts?.includes(effort) ?? false;
}

/**
 * Politique de la fiche du fournisseur (`policy`, obligatoire : aucune politique par défaut) ajoutée
 * au corps de chaque requête chat/completions :
 * - `provider.data_collection = "deny"` + `provider.zdr = true` : uniquement des fournisseurs
 *   sans conservation ni entraînement (zéro-rétention) ;
 * - `provider.only` seulement si un hébergeur du modèle est trop petit pour la requête : ceux, sans conservation,
 *   qui peuvent la recevoir (cf. online-context-window.ts) ;
 * - `service_tier = "default"` : écarte les paliers « priority », plus chers, que le routage peut sinon choisir seul ;
 *   les hébergeurs au palier normal restent tous admis ;
 * - `reasoning.effort` seulement si `PRAXIA_ONLINE_REASONING_EFFORT` est posé et accepté par le modèle
 *   (`reasoningEfforts` de la table) ; sinon rien n'est envoyé : défaut du modèle, jamais un refus.
 */
export function withOnlinePolicy<T extends Record<string, unknown>>(
  body: T,
  env: NodeJS.ProcessEnv,
  policy: OnlineProviderPolicy,
): T & { provider?: Record<string, unknown> } {
  // Fiche sans routage OpenRouter (Mistral, etc.) : corps inchangé, aucun champ propre à OpenRouter envoyé.
  if (!policy.zdr || !policy.dataCollection) return body;
  const existing = (body.provider ?? {}) as Record<string, unknown>;
  const requested = onlineReasoningEffort(env);
  const accepted = OPENROUTER_TABLE.models.find((m) => m.id === body.model)?.reasoningEfforts;
  const effort = requested && accepted && !accepted.includes(requested) ? undefined : requested;
  const only = typeof body.model === "string" ? hostsForRequest(body.model, JSON.stringify(body).length) : null;
  const standard = typeof body.model === "string" && hasStandardHost(body.model);
  return {
    ...body,
    ...(standard ? { service_tier: "default" } : {}),
    provider: { ...existing, ...(only ? { only } : {}), data_collection: policy.dataCollection, zdr: policy.zdr },
    ...(effort ? { reasoning: { ...((body.reasoning ?? {}) as Record<string, unknown>), effort } } : {}),
  };
}

/** Indice d'affichage de la clé : « …abcd » (4 derniers caractères au plus), jamais la clé. */
export function keyHint(key: string | null | undefined): string | null {
  if (!key) return null;
  return `…${key.slice(-4)}`;
}

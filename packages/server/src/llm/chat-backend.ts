// Résolveur UNIQUE du moteur de conversation (chat agent, titres, compaction,
// analyses / conclusions). Les embeddings et la recherche restent TOUJOURS locaux
// (bge-m3 via Ollama) : ce résolveur ne concerne que la génération de texte.
//
// Priorité : réglage du cabinet en base chiffrée > repli env (dev) > local.
import { agentBaseUrlFromOllama } from "../api/v1/praxia/agent/model.js";
import { resolveChatModelId } from "../api/v1/praxia/agent/resolve-model.js";
import { modelAllowedWithoutWeb, webToolsDisabled } from "../api/v1/praxia/agent/web-tools-policy.js";
import { effectiveNumCtx } from "../api/v1/praxia/agent/compaction/conversation-budget.js";
import { hasCurrentConsent, hasRequiredAcks, type AiModelSettingsStoreApi } from "../persistence/ai-model-settings-store.js";
import { onlineProviderForBaseUrl, plausibleContextTokens, providerBaseUrl, staticModelsFor, type OnlineProviderId, type OnlineProviderRef, type RemoteModel } from "@praxia/model-selector";
import { isLoopbackUrl, isProductionEnv } from "./loopback-url.js";
import { resolveProviderModel } from "./online-model-allowlist.js";
import { isOnlineProviderPendingClear } from "./online-pending-clear.js";
import { readOnlineWindow } from "./online-context-window.js";
import { DEFAULT_ONLINE_MODEL_ID, DEFAULT_ONLINE_NUM_CTX } from "./openrouter.js";

export { ONLINE_REQUEST_TIMEOUT_MS } from "./openrouter.js";

export interface LocalChatBackend {
  kind: "local";
  baseUrl: string;
  modelId: string;
  numCtx: number;
}

export interface OnlineChatBackend {
  kind: "online";
  /** Fiche du fournisseur (politique envoyée) ; "unverified" = hôte du repli env sans fiche : masqué, sans politique. */
  providerId: OnlineProviderRef;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  /** Contexte utilisé : toute la fenêtre du modèle (Auto), ou la valeur choisie si elle est plus petite. */
  numCtx: number;
  /** Fenêtre du modèle ; null (ou absent) = inconnue. */
  windowTokens?: number | null;
  /** "settings" = réglage du cabinet (hôte figé) ; "env" = repli dev (PRAXIA_AGENT_*). */
  source: "settings" | "env";
}

export type ChatBackend = LocalChatBackend | OnlineChatBackend;

/** Fenêtre du modèle : lue chez le fournisseur, sinon dans sa liste enregistrée (taille crédible seulement), sinon table. */
export function onlineWindowTokens(providerId: OnlineProviderRef, modelId: string, verified: readonly RemoteModel[] = []): number | null {
  if (providerId === "unverified") return null;
  return (
    readOnlineWindow(providerId, modelId) ??
    plausibleContextTokens(verified.find((m) => m.id === modelId)?.contextTokens) ??
    staticModelsFor(providerId).models.find((m) => m.id === modelId)?.contextTokens ??
    null
  );
}

/**
 * Contexte en ligne. Choix explicite (`PRAXIA_AGENT_NUM_CTX`, puis réglage du cabinet) ramené à la fenêtre du modèle ;
 * sans choix (Auto), toute la fenêtre. Recalculé à chaque appel : Auto suit le changement de modèle.
 */
function onlineContext(
  env: NodeJS.ProcessEnv,
  providerId: OnlineProviderRef,
  modelId: string,
  settings?: { verifiedModels?: readonly RemoteModel[]; contextLimit?: number | null },
): { numCtx: number; windowTokens: number | null } {
  const windowTokens = onlineWindowTokens(providerId, modelId, settings?.verifiedModels);
  const fromEnv = Number.parseInt(env.PRAXIA_AGENT_NUM_CTX?.trim() ?? "", 10);
  const chosen = Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : (settings?.contextLimit ?? null);
  const numCtx = chosen === null ? (windowTokens ?? DEFAULT_ONLINE_NUM_CTX) : Math.min(chosen, windowTokens ?? chosen);
  return { numCtx, windowTokens };
}

/** Config en ligne posée par l'env (dev) : URL ET clé non vides. */
function envOnline(env: NodeJS.ProcessEnv): { baseUrl: string; apiKey: string } | null {
  const baseUrl = env.PRAXIA_AGENT_BASE_URL?.trim();
  const apiKey = env.PRAXIA_AGENT_API_KEY?.trim();
  return baseUrl && apiKey ? { baseUrl, apiKey } : null;
}

/**
 * App packagée (le desktop pose PRAXIA_STRICT_CORS=1 en prod) ou build de production : le repli env est réservé
 * au développement — jamais de bascule en ligne sans réglage ni consentement.
 */
function isPackagedApp(env: NodeJS.ProcessEnv): boolean {
  return isProductionEnv(env);
}

/**
 * Moteur « local » : uniquement un hôte de boucle locale VÉRIFIÉ (cf. loopback-url.ts). Tout autre hôte :
 * refus net en production ; en dev, classé en ligne (fournisseur de la fiche ou « unverified »), donc masqué.
 */
function localBackend(env: NodeJS.ProcessEnv): ChatBackend {
  const online = envOnline(env);
  // Quand l'env décrit un moteur EN LIGNE, ses PRAXIA_AGENT_* ne valent pas pour le local :
  // le local reste sur Ollama, avec le modèle installé (pas l'identifiant OpenRouter).
  const baseUrl =
    (online ? undefined : env.PRAXIA_AGENT_BASE_URL?.trim()) ||
    agentBaseUrlFromOllama(env.OLLAMA_BASE_URL) ||
    "http://127.0.0.1:11434/v1";
  const modelId = resolveChatModelId(online ? { ...env, PRAXIA_AGENT_MODEL: undefined } : env);
  if (isLoopbackUrl(baseUrl)) return { kind: "local", baseUrl, modelId, numCtx: effectiveNumCtx(env) };
  if (isPackagedApp(env)) {
    throw new Error("moteur local hors boucle locale refusé : l'adresse du modèle doit être 127.0.0.1, ::1 ou localhost");
  }
  return {
    kind: "online",
    providerId: onlineProviderForBaseUrl(baseUrl),
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiKey: env.PRAXIA_AGENT_API_KEY?.trim() ?? "",
    modelId,
    ...onlineContext(env, onlineProviderForBaseUrl(baseUrl), modelId),
    source: "env",
  };
}

export function resolveChatBackend(args: {
  cabinet_id: string;
  env: NodeJS.ProcessEnv;
  store: AiModelSettingsStoreApi | null | undefined;
}): ChatBackend {
  const { env } = args;
  const settings = args.store?.get({ cabinet_id: args.cabinet_id }) ?? null;
  if (settings) {
    // En ligne seulement si : clé du fournisseur, consentement en vigueur, TOUTES les cases de la fiche cochées
    // (persistées), et couple (fournisseur, modèle) dans la liste blanche. Sinon rien ne part : moteur local.
    // Effacement de la clé demandé mais non confirmé : rien ne part vers ce fournisseur (moteur local).
    if (
      settings.mode === "online" &&
      settings.apiKey &&
      hasCurrentConsent(settings) &&
      hasRequiredAcks(settings) &&
      !isOnlineProviderPendingClear(settings.provider, env)
    ) {
      const providerId = settings.provider;
      const verified = settings.verifiedModels ?? [];
      const modelId = resolveProviderModel(providerId, settings.modelId, verified);
      const webOk = modelId !== null && (!webToolsDisabled(env) || modelAllowedWithoutWeb(modelId, providerId, verified));
      // Adresse de la fiche ; identifiant de produit manquant ou invalide (Infomaniak) : fail-closed, moteur local.
      const baseUrl = onlineBaseUrl(providerId, settings);
      if (modelId !== null && webOk && baseUrl !== null) {
        return {
          kind: "online",
          providerId,
          baseUrl,
          apiKey: settings.apiKey,
          modelId,
          ...onlineContext(env, providerId, modelId, settings),
          source: "settings",
        };
      }
    }
    return localBackend(env);
  }
  const online = isPackagedApp(env) ? null : envOnline(env);
  if (online) {
    const modelId = env.PRAXIA_AGENT_MODEL?.trim() || DEFAULT_ONLINE_MODEL_ID;
    if (webToolsDisabled(env) && !modelAllowedWithoutWeb(modelId)) {
      throw new Error("modèle hors liste blanche refusé (PRAXIA_DISABLE_WEB_TOOLS=1) : recherche web possible");
    }
    return {
      kind: "online",
      providerId: onlineProviderForBaseUrl(online.baseUrl),
      baseUrl: online.baseUrl.replace(/\/+$/, ""),
      apiKey: online.apiKey,
      modelId,
      ...onlineContext(env, onlineProviderForBaseUrl(online.baseUrl), modelId),
      source: "env",
    };
  }
  return localBackend(env);
}

/** Adresse d'appel du fournisseur actif (`providerBaseUrl`, seule source) ; null si elle ne peut pas être construite. */
function onlineBaseUrl(providerId: OnlineProviderId, settings: { euEndpoint?: boolean; productId?: string | null }): string | null {
  try {
    return providerBaseUrl(providerId, {
      ...(settings.euEndpoint !== undefined ? { euEndpoint: settings.euEndpoint } : {}),
      ...(settings.productId !== undefined && settings.productId !== null ? { productId: settings.productId } : {}),
    });
  } catch {
    return null;
  }
}

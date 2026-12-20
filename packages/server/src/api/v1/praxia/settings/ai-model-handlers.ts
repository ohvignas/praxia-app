// Handlers Réglages › Modèle IA : mode local (défaut) / en ligne chez un fournisseur à fiche (clé du cabinet).
// SÉCURITÉ : aucune clé n'est JAMAIS renvoyée (GET / PUT / test / modèles) — `hasKey` + 4 derniers caractères.
// L'hôte est celui de la fiche (aucune URL saisie) ; les modèles sont une liste blanche par couple (fournisseur, modèle).
import { authenticate, praxiaError, requireHostIdentity, type PraxiaHandlerContext, type PraxiaOutcome } from "../context.js";
import {
  AiModelOnlineRequirementError,
  hasCurrentConsent,
  type AiModelSettings,
  type AiModelSettingsStoreApi,
  type ProviderSettings,
} from "../../../../persistence/ai-model-settings-store.js";
import { onlineWindowTokens, resolveChatBackend } from "../../../../llm/chat-backend.js";
import { isAllowedProviderModel, resolveProviderModel } from "../../../../llm/online-model-allowlist.js";
import { DEFAULT_ONLINE_MODEL_ID, ONLINE_MODELS, keyHint } from "../../../../llm/openrouter.js";
import {
  ONLINE_PROVIDERS,
  acceptCustomModel,
  listProviderModels,
  missingAcks,
  priceTierOf,
  providerChoices,
  providerSheet,
  staticModelsFor,
  testProviderKey,
  type OnlineProviderId,
  type RemoteModel,
} from "@praxia/model-selector";
import {
  AiModelModelsRequest,
  AiModelTestRequest,
  ProviderSettingsUpdateRequest,
  aiModelSettingsUpdateRequest,
  type AiModelConnectionTestResult,
  type AiModelModelsResult,
  type AiModelSettingsView,
  type OnlineModelView,
  type ProviderStatusView,
} from "./types.js";

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const STORE_UNAVAILABLE = "Réglage indisponible : la base chiffrée n'est pas ouverte.";
const ONLINE_REQUIREMENT =
  "Pour activer le modèle en ligne, enregistrez une clé du fournisseur, choisissez un modèle vérifié et cochez toutes les cases d'accord.";
const INVALID_BODY =
  "Réglage invalide : vérifiez la clé du fournisseur (format attendu) et le modèle choisi.";

/** Modèles proposés : table datée de la fiche (et liste historique OpenRouter) ∪ modèles vérifiés chez le fournisseur. */
export function modelsView(providerId: OnlineProviderId, verified: readonly RemoteModel[]): OnlineModelView[] {
  const table: OnlineModelView[] = staticModelsFor(providerId).models.map((m) => ({
    id: m.id,
    label: m.label,
    contextTokens: onlineWindowTokens(providerId, m.id),
    priceTier: priceTierOf(m.price),
    origin: "table",
  }));
  if (providerId === "openrouter") {
    for (const m of ONLINE_MODELS) {
      if (!table.some((t) => t.id === m.id)) table.push({ id: m.id, label: m.label, contextTokens: null, priceTier: null, origin: "table" });
    }
  }
  for (const m of verified) {
    if (!table.some((t) => t.id === m.id) && isAllowedProviderModel(providerId, m.id, verified)) {
      table.push({ id: m.id, label: m.id, contextTokens: onlineWindowTokens(providerId, m.id, verified), priceTier: null, origin: m.unverified ? "unverified" : "verified" });
    }
  }
  return table;
}

function providerState(store: AiModelSettingsStoreApi, cabinetId: string, providerId: OnlineProviderId, active: AiModelSettings | null): ProviderSettings | null {
  const p = store.getProvider?.({ cabinet_id: cabinetId, providerId });
  if (p) return p;
  // Doublure ancienne sans réglage par fournisseur : l'état du fournisseur actif seulement.
  if (active && active.provider === providerId) {
    return {
      providerId,
      apiKey: active.apiKey,
      acks: [...(active.acks ?? [])],
      verifiedModels: [...(active.verifiedModels ?? [])],
      euEndpoint: active.euEndpoint ?? false,
      productId: active.productId ?? null,
      updatedAt: active.updatedAt,
    };
  }
  return null;
}

/** La fiche exige un identifiant de produit (Infomaniak) et aucun n'est enregistré : aucun appel ne peut partir. */
function missingProductId(providerId: OnlineProviderId, p: ProviderSettings | null): boolean {
  return providerSheet(providerId).productId !== null && !p?.productId;
}

function noProductId(providerId: OnlineProviderId): string {
  return `Aucun identifiant de produit ${providerSheet(providerId).displayName} n'est enregistré.`;
}

function productIdOf(p: ProviderSettings | null): { productId?: string } {
  return p?.productId ? { productId: p.productId } : {};
}

function statusView(providerId: OnlineProviderId, p: ProviderSettings | null): ProviderStatusView {
  const acks = p?.acks ?? [];
  return {
    providerId,
    hasKey: Boolean(p?.apiKey),
    keyHint: keyHint(p?.apiKey),
    acks: [...acks],
    acksComplete: missingAcks(providerId, acks).length === 0,
    euEndpoint: p?.euEndpoint ?? false,
    productId: p?.productId ?? null,
    models: modelsView(providerId, p?.verifiedModels ?? []),
  };
}

function toView(settings: AiModelSettings | null, ctx: PraxiaHandlerContext, cabinetId: string): AiModelSettingsView {
  const backend = resolveChatBackend({ cabinet_id: cabinetId, env: process.env, store: ctx.aiModelSettings });
  const store = ctx.aiModelSettings as AiModelSettingsStoreApi;
  const providerId = settings?.provider ?? "openrouter";
  const providers = providerChoices().flatMap((c) =>
    c.id === "local" ? [] : [statusView(c.id, providerState(store, cabinetId, c.id, settings))],
  );
  return {
    mode: settings?.mode ?? "local",
    providerId,
    modelId: settings?.modelId ?? DEFAULT_ONLINE_MODEL_ID,
    models: ONLINE_MODELS.map((m) => ({ ...m })),
    hasKey: Boolean(settings?.apiKey),
    keyHint: keyHint(settings?.apiKey),
    // Un consentement donné sur un texte antérieur ne compte pas : l'UI redemande l'accord.
    consentAt: settings && hasCurrentConsent(settings) ? settings.consentAt : null,
    consentOutdated: Boolean(settings?.consentAt) && !(settings && hasCurrentConsent(settings)),
    effective: backend.kind,
    effectiveProviderId: backend.kind === "online" ? backend.providerId : null,
    providers,
    // En ligne seulement : en local le backend ne reçoit pas encore OLLAMA_NUM_CTX (C7), sa
    // valeur (8192 par défaut) serait fausse. Le renderer prend alors le num_ctx local du main.
    ...(backend.kind === "online" ? { contextWindow: backend.numCtx, contextWindowMax: backend.windowTokens ?? null } : {}),
    contextLimit: settings?.contextLimit ?? null,
  };
}

async function identify(
  ctx: PraxiaHandlerContext,
  bearer: string | null,
): Promise<{ userId: number; cabinetId: string } | PraxiaOutcome<never>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  return auth;
}

export async function handleGetAiModelSettings(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<AiModelSettingsView>> {
  const identity = await identify(ctx, bearer);
  if ("ok" in identity) return identity;
  if (!ctx.aiModelSettings) return praxiaError(500, "api_error", STORE_UNAVAILABLE);
  await ctx.chatLlm?.prepareContextWindow?.();
  const settings = ctx.aiModelSettings.get({ cabinet_id: identity.cabinetId });
  return { ok: true, status: 200, body: toView(settings, ctx, identity.cabinetId) };
}

export async function handlePutAiModelSettings(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<AiModelSettingsView>> {
  // Clé, modèle et consentement du cabinet : poste hôte uniquement (jamais un poste Link).
  const identity = await requireHostIdentity(ctx, bearer);
  if ("ok" in identity) return identity;
  if (!ctx.aiModelSettings) return praxiaError(500, "api_error", STORE_UNAVAILABLE);
  const store = ctx.aiModelSettings;
  const cabinetId = identity.cabinetId;
  const previous = store.get({ cabinet_id: cabinetId });

  // Liste blanche par couple : modèles de la fiche ∪ modèles vérifiés auprès de l'API de CE fournisseur.
  const schema = aiModelSettingsUpdateRequest((providerId, modelId) =>
    isAllowedProviderModel(providerId, modelId, providerState(store, cabinetId, providerId, previous)?.verifiedModels ?? []),
  );
  // Message fixe : jamais l'entrée (une clé mal formée) recopiée dans l'erreur.
  const parsed = schema.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", INVALID_BODY);

  const { mode, providerId: requested, modelId, apiKey, consent, acks, euEndpoint, productId, contextLimit } = parsed.data;
  const providerId = requested ?? previous?.provider ?? "openrouter";
  const consentAt =
    consent === true
      ? previous && hasCurrentConsent(previous)
        ? (previous.consentAt ?? new Date().toISOString())
        : new Date().toISOString()
      : consent === false
        ? null
        : undefined;

  // Réglage propre au fournisseur (clé, cases, option) : écrit d'abord, conservé même si le passage en ligne échoue.
  const providerWrite = requested !== undefined || acks !== undefined || euEndpoint !== undefined || productId !== undefined;
  if (providerWrite) {
    if (!store.setProvider) return praxiaError(500, "api_error", STORE_UNAVAILABLE);
    store.setProvider({
      cabinet_id: cabinetId,
      providerId,
      ...(apiKey !== undefined ? { apiKey } : {}),
      ...(acks !== undefined ? { acks } : {}),
      ...(euEndpoint !== undefined ? { euEndpoint } : {}),
      ...(productId !== undefined ? { productId } : {}),
    });
  }

  if (mode === "online") {
    const p = providerState(store, cabinetId, providerId, previous);
    const model = resolveProviderModel(providerId, modelId ?? previous?.modelId ?? "", p?.verifiedModels ?? []);
    // Cases de la fiche non toutes cochées (persistées), ou aucun modèle permis : refus, rien ne part.
    // Idem si la fiche exige un identifiant de produit (Infomaniak) et qu'il manque : aucune adresse d'appel.
    if (missingAcks(providerId, p?.acks ?? []).length > 0 || model === null || missingProductId(providerId, p)) {
      return praxiaError(400, "invalid_request_error", ONLINE_REQUIREMENT);
    }
  }

  try {
    store.set({
      cabinet_id: cabinetId,
      mode,
      ...(requested !== undefined ? { providerId } : {}),
      ...(modelId !== undefined ? { modelId } : {}),
      // Sans fournisseur indiqué : clé du fournisseur actif (chemin historique).
      ...(apiKey !== undefined && !providerWrite ? { apiKey } : {}),
      ...(consentAt !== undefined ? { consentAt } : {}),
      ...(contextLimit !== undefined ? { contextLimit } : {}),
    });
  } catch (err) {
    if (err instanceof AiModelOnlineRequirementError) return praxiaError(400, "invalid_request_error", ONLINE_REQUIREMENT);
    throw err;
  }

  await ctx.audit.log({
    action_type: "config_change",
    user_id: identity.userId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });

  await ctx.chatLlm?.prepareContextWindow?.();
  const settings = store.get({ cabinet_id: cabinetId });
  return { ok: true, status: 200, body: toView(settings, ctx, cabinetId) };
}

/** « Tester la clé » enregistrée d'un fournisseur (appel minimal à l'URL de la fiche) — aucune donnée de dossier. */
export async function handleTestAiModelConnection(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  fetchFn: FetchFn = (url, init) => fetch(url, init),
  rawBody: unknown = {},
): Promise<PraxiaOutcome<AiModelConnectionTestResult>> {
  const identity = await identify(ctx, bearer);
  if ("ok" in identity) return identity;
  if (!ctx.aiModelSettings) return praxiaError(500, "api_error", STORE_UNAVAILABLE);
  const parsed = AiModelTestRequest.safeParse(rawBody ?? {});
  if (!parsed.success) return praxiaError(400, "invalid_request_error", INVALID_BODY);
  const active = ctx.aiModelSettings.get({ cabinet_id: identity.cabinetId });
  const providerId = parsed.data.providerId ?? active?.provider ?? "openrouter";
  const p = providerState(ctx.aiModelSettings, identity.cabinetId, providerId, active);
  if (!p?.apiKey) {
    return praxiaError(400, "invalid_request_error", `Aucune clé ${providerSheet(providerId).displayName} n'est enregistrée.`);
  }
  if (missingProductId(providerId, p)) return praxiaError(400, "invalid_request_error", noProductId(providerId));
  const result = await testProviderKey({ providerId, apiKey: p.apiKey, fetch: fetchFn, euEndpoint: p.euEndpoint, ...productIdOf(p) });
  return { ok: true, status: 200, body: { ok: result.outcome === "ok", outcome: result.outcome, message: result.message } };
}

/** Liste des modèles : rafraîchie par l'API `/models` du fournisseur, ou modèle personnalisé vérifié contre elle. */
/** Réglage d'UN fournisseur (clé, cases, option UE) : rien d'autre ne change. La clé n'est jamais renvoyée. */
export async function handlePutProviderSettings(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ProviderStatusView>> {
  const identity = await requireHostIdentity(ctx, bearer);
  if ("ok" in identity) return identity;
  const store = ctx.aiModelSettings;
  if (!store?.setProvider) return praxiaError(500, "api_error", STORE_UNAVAILABLE);
  const parsed = ProviderSettingsUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", INVALID_BODY);
  const { providerId, apiKey, acks, euEndpoint, productId } = parsed.data;
  const saved = store.setProvider({
    cabinet_id: identity.cabinetId,
    providerId,
    ...(apiKey !== undefined ? { apiKey } : {}),
    ...(acks !== undefined ? { acks } : {}),
    ...(euEndpoint !== undefined ? { euEndpoint } : {}),
    ...(productId !== undefined ? { productId } : {}),
  });
  await ctx.audit.log({
    action_type: "config_change",
    user_id: identity.userId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });
  return { ok: true, status: 200, body: statusView(providerId, saved) };
}

export async function handleAiModelModels(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  fetchFn: FetchFn = (url, init) => fetch(url, init),
): Promise<PraxiaOutcome<AiModelModelsResult>> {
  const identity = await requireHostIdentity(ctx, bearer);
  if ("ok" in identity) return identity;
  const store = ctx.aiModelSettings;
  if (!store?.setProvider) return praxiaError(500, "api_error", STORE_UNAVAILABLE);
  const parsed = AiModelModelsRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", INVALID_BODY);
  const { providerId, customModelId } = parsed.data;
  const name = ONLINE_PROVIDERS[providerId].displayName;
  const active = store.get({ cabinet_id: identity.cabinetId });
  const p = providerState(store, identity.cabinetId, providerId, active);
  const ok = (verified: readonly RemoteModel[]): PraxiaOutcome<AiModelModelsResult> => ({
    ok: true,
    status: 200,
    body: { ok: true, models: modelsView(providerId, verified) },
  });
  const kept = p?.verifiedModels ?? [];
  // Modèle personnalisé : retenu hors liste, marqué `unverified` (non vérifié par Praxia), sans appel au fournisseur.
  if (customModelId !== undefined) {
    const check = acceptCustomModel(providerId, customModelId);
    if (!check.ok) return { ok: true, status: 200, body: { ok: false, reason: check.reason, message: check.message } };
    const verified = [...kept.filter((m) => m.id !== check.model.id), check.model];
    store.setProvider({ cabinet_id: identity.cabinetId, providerId, verifiedModels: verified });
    return ok(verified);
  }
  // OpenRouter : liste figée (et modèles personnalisés retenus), sans lecture de l'API.
  if (providerId === "openrouter") return ok(kept);
  if (!p?.apiKey) return { ok: true, status: 200, body: { ok: false, reason: "no_key", message: `Aucune clé ${name} n'est enregistrée.` } };
  if (missingProductId(providerId, p)) {
    return { ok: true, status: 200, body: { ok: false, reason: "no_product_id", message: noProductId(providerId) } };
  }
  const list = await listProviderModels({ providerId, apiKey: p.apiKey, fetch: fetchFn, euEndpoint: p.euEndpoint, ...productIdOf(p) });
  if (!list.ok) return { ok: true, status: 200, body: { ok: false, reason: "provider_error", outcome: list.result.outcome, message: list.result.message } };
  // Le rafraîchissement remplace la liste lue chez le fournisseur et garde les modèles personnalisés.
  const verified = [...list.models, ...kept.filter((m) => m.unverified && !list.models.some((l) => l.id === m.id))];
  store.setProvider({ cabinet_id: identity.cabinetId, providerId, verifiedModels: verified });
  return ok(verified);
}

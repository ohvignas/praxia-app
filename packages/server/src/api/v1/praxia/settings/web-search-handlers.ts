// Handlers Réglages › Recherche web : get / update du moteur (DuckDuckGo défaut / Perplexity).
// SÉCURITÉ : la clé Perplexity n'est JAMAIS renvoyée (ni GET ni PUT) — seul `hasPerplexityKey`.
import {
  authenticate,
  praxiaError,
  requireHostIdentity,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import type { WebSearchSettings } from "../../../../persistence/web-search-settings-store.js";
import { WebSearchSettingsUpdateRequest, type WebSearchSettingsView } from "./types.js";

/** Projette le réglage interne vers la vue exposée, sans jamais inclure la clé brute. */
function toView(settings: WebSearchSettings): WebSearchSettingsView {
  return {
    provider: settings.provider,
    hasPerplexityKey: settings.perplexityKey != null && settings.perplexityKey !== "",
  };
}

const DEFAULT_SETTINGS: WebSearchSettings = { provider: "duckduckgo", perplexityKey: null };

export async function handleGetWebSearchSettings(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<WebSearchSettingsView>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!ctx.webSearchSettings) {
    return praxiaError(500, "api_error", "Web search settings store unavailable (encrypted database not mounted)");
  }

  const settings = ctx.webSearchSettings.get({ cabinet_id: identity.cabinetId }) ?? DEFAULT_SETTINGS;
  return { ok: true, status: 200, body: toView(settings) };
}

export async function handlePutWebSearchSettings(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<WebSearchSettingsView>> {
  // Moteur et clé Perplexity du cabinet : poste hôte uniquement (jamais un poste Link).
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth;

  const parsed = WebSearchSettingsUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.webSearchSettings) {
    return praxiaError(500, "api_error", "Web search settings store unavailable (encrypted database not mounted)");
  }

  // `perplexityKey` absent (undefined) → la clé existante est conservée (cf. store).
  ctx.webSearchSettings.set({
    cabinet_id: identity.cabinetId,
    provider: parsed.data.provider,
    ...(parsed.data.perplexityKey !== undefined ? { perplexityKey: parsed.data.perplexityKey } : {}),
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

  const settings = ctx.webSearchSettings.get({ cabinet_id: identity.cabinetId }) ?? DEFAULT_SETTINGS;
  return { ok: true, status: 200, body: toView(settings) };
}

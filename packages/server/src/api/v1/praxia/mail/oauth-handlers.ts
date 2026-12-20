// Handlers HTTP du flux OAuth Microsoft (web). Trois endpoints :
//   GET /v1/mail/oauth/microsoft/configured  → { configured } (le backend a-t-il un client id ?)
//   GET /v1/mail/oauth/microsoft/start       → { url }        (authentifié ; renvoie l'URL Microsoft)
//   GET /v1/mail/oauth/microsoft/callback     → redirection navigateur (NON authentifié ; state-bound)
import {
  authenticate, praxiaError, requireHostIdentity,
  type PraxiaHandlerContext, type PraxiaOutcome,
} from "../context.js";
import {
  microsoftOauthConfig, beginMicrosoftOAuth, completeMicrosoftOAuth, PendingOAuthStore,
} from "../../../../email/microsoft-oauth.js";
import {
  googleOauthConfig, beginGoogleOAuth, completeGoogleOAuth,
} from "../../../../email/google-oauth.js";
import { kickoffInitialSync } from "./handlers.js";

// Une instance par fournisseur, par process backend. Le state opaque y vit ~10 min.
const pending = new PendingOAuthStore();
const googlePending = new PendingOAuthStore();

function backendBase(): string {
  return process.env.PRAXIA_OAUTH_REDIRECT_BASE ?? "http://localhost:3001";
}
function appBase(): string {
  return `${process.env.PRAXIA_APP_URL ?? "http://localhost:5173"}/#/settings/connected`;
}
export function microsoftRedirectUri(): string {
  return `${backendBase()}/v1/mail/oauth/microsoft/callback`;
}
export function googleRedirectUri(): string {
  return `${backendBase()}/v1/mail/oauth/google/callback`;
}

export async function handleMicrosoftOAuthConfigured(
  bearer: string | null, ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ configured: boolean }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const cfg = microsoftOauthConfig(process.env.PRAXIA_MS_CLIENT_ID);
  return { ok: true, status: 200, body: { configured: cfg.isConfigured } };
}

export async function handleMicrosoftOAuthStart(
  bearer: string | null, ctx: PraxiaHandlerContext, now: number = Date.now(),
): Promise<PraxiaOutcome<{ url: string }>> {
  // Rattacher une boîte comme compte mail du cabinet : poste hôte uniquement. Le callback (sans auth) ne finalise que les `state` créés ici.
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { cabinetId: string };
  const cfg = microsoftOauthConfig(process.env.PRAXIA_MS_CLIENT_ID);
  if (!cfg.isConfigured) {
    return praxiaError(400, "invalid_request_error", "OAuth Microsoft non configuré (PRAXIA_MS_CLIENT_ID manquant).");
  }
  const { url } = beginMicrosoftOAuth({
    store: pending,
    clientId: cfg.clientId,
    redirectUri: microsoftRedirectUri(),
    cabinetId: identity.cabinetId,
    now,
  });
  return { ok: true, status: 200, body: { url } };
}

export interface OAuthCallbackResult {
  redirectTo: string;
}

/**
 * Termine le flux : échange le code (state-bound), crée le compte chiffré, puis
 * renvoie l'URL de retour vers l'app. Ne lève jamais : redirige toujours vers
 * l'app avec un paramètre de succès ou d'erreur (lisible par ConnectedSection).
 */
export async function handleMicrosoftOAuthCallback(
  query: { code?: string; state?: string; error?: string },
  ctx: PraxiaHandlerContext,
  opts: { now?: number; fetchImpl?: typeof fetch } = {},
): Promise<OAuthCallbackResult> {
  const now = opts.now ?? Date.now();
  if (query.error || !query.code || !query.state) {
    return { redirectTo: `${appBase()}?mail_error=${encodeURIComponent(query.error ?? "missing_code")}` };
  }
  if (!ctx.mail || !ctx.mailProviderFactory) {
    return { redirectTo: `${appBase()}?mail_error=store_unavailable` };
  }
  const cfg = microsoftOauthConfig(process.env.PRAXIA_MS_CLIENT_ID);
  try {
    const { tokens, cabinetId } = await completeMicrosoftOAuth({
      store: pending,
      clientId: cfg.clientId,
      redirectUri: microsoftRedirectUri(),
      code: query.code,
      state: query.state,
      now,
      ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
    });
    const authBlob = JSON.stringify({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt,
    });
    const provider = ctx.mailProviderFactory("microsoft", authBlob);
    let ok = false;
    try { ok = await provider.verify(); } catch { ok = false; }
    if (!ok) return { redirectTo: `${appBase()}?mail_error=verify_failed` };
    const acc = ctx.mail.createAccount({
      cabinet_id: cabinetId,
      provider: "microsoft",
      email: tokens.email || "Compte Microsoft",
      display_name: null,
      auth_blob: authBlob,
    });
    kickoffInitialSync(ctx, provider, acc.id, cabinetId);
    return { redirectTo: `${appBase()}?mail_connected=microsoft` };
  } catch {
    return { redirectTo: `${appBase()}?mail_error=exchange_failed` };
  }
}

// --- Google (Gmail) — mêmes 3 endpoints, requiert client id + secret ---------

export async function handleGoogleOAuthConfigured(
  bearer: string | null, ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ configured: boolean }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const cfg = googleOauthConfig(process.env.PRAXIA_GOOGLE_CLIENT_ID, process.env.PRAXIA_GOOGLE_CLIENT_SECRET);
  return { ok: true, status: 200, body: { configured: cfg.isConfigured } };
}

export async function handleGoogleOAuthStart(
  bearer: string | null, ctx: PraxiaHandlerContext, now: number = Date.now(),
): Promise<PraxiaOutcome<{ url: string }>> {
  // Rattacher une boîte comme compte mail du cabinet : poste hôte uniquement. Le callback (sans auth) ne finalise que les `state` créés ici.
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { cabinetId: string };
  const cfg = googleOauthConfig(process.env.PRAXIA_GOOGLE_CLIENT_ID, process.env.PRAXIA_GOOGLE_CLIENT_SECRET);
  if (!cfg.isConfigured) {
    return praxiaError(400, "invalid_request_error", "OAuth Google non configuré (PRAXIA_GOOGLE_CLIENT_ID / _SECRET manquants).");
  }
  const { url } = beginGoogleOAuth({
    store: googlePending,
    clientId: cfg.clientId,
    redirectUri: googleRedirectUri(),
    cabinetId: identity.cabinetId,
    now,
  });
  return { ok: true, status: 200, body: { url } };
}

export async function handleGoogleOAuthCallback(
  query: { code?: string; state?: string; error?: string },
  ctx: PraxiaHandlerContext,
  opts: { now?: number; fetchImpl?: typeof fetch } = {},
): Promise<OAuthCallbackResult> {
  const now = opts.now ?? Date.now();
  if (query.error || !query.code || !query.state) {
    return { redirectTo: `${appBase()}?mail_error=${encodeURIComponent(query.error ?? "missing_code")}` };
  }
  if (!ctx.mail || !ctx.mailProviderFactory) {
    return { redirectTo: `${appBase()}?mail_error=store_unavailable` };
  }
  const cfg = googleOauthConfig(process.env.PRAXIA_GOOGLE_CLIENT_ID, process.env.PRAXIA_GOOGLE_CLIENT_SECRET);
  try {
    const { tokens, cabinetId } = await completeGoogleOAuth({
      store: googlePending,
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      redirectUri: googleRedirectUri(),
      code: query.code,
      state: query.state,
      now,
      ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
    });
    const authBlob = JSON.stringify({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt,
    });
    const provider = ctx.mailProviderFactory("gmail", authBlob);
    let ok = false;
    try { ok = await provider.verify(); } catch { ok = false; }
    if (!ok) return { redirectTo: `${appBase()}?mail_error=verify_failed` };
    const acc = ctx.mail.createAccount({
      cabinet_id: cabinetId,
      provider: "gmail",
      email: tokens.email || "Compte Gmail",
      display_name: null,
      auth_blob: authBlob,
    });
    kickoffInitialSync(ctx, provider, acc.id, cabinetId);
    return { redirectTo: `${appBase()}?mail_connected=gmail` };
  } catch {
    return { redirectTo: `${appBase()}?mail_error=exchange_failed` };
  }
}

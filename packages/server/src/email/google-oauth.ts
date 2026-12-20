// OAuth Google (Gmail) — flux web côté backend (PKCE + client_secret).
//
// Différence avec Microsoft : Google EXIGE un `client_secret` à l'échange de code
// et au refresh (clients « Application Web »). Le secret vit dans
// PRAXIA_GOOGLE_CLIENT_SECRET (.env.local, jamais committé). On demande aussi
// `access_type=offline` + `prompt=consent` pour obtenir un refresh token.
//
// Réutilise les primitives PKCE + le PendingOAuthStore du module Microsoft
// (mêmes mécanismes anti-CSRF / state usage unique / TTL).
import type { PendingOAuthStore} from "./microsoft-oauth.js";
import {
  generateVerifier, challengeFromVerifier, parseIdTokenEmail
} from "./microsoft-oauth.js";

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
// gmail.modify = lecture + écriture (hors suppression définitive) ; gmail.send = envoi.
// openid+email → id_token avec l'adresse.
const SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.send",
];

export interface GoogleOauthConfig {
  clientId: string;
  clientSecret: string;
  scopes: string[];
  isConfigured: boolean;
}

export function googleOauthConfig(
  clientIdEnv: string | undefined,
  clientSecretEnv: string | undefined,
): GoogleOauthConfig {
  const clientId = clientIdEnv ?? "";
  const clientSecret = clientSecretEnv ?? "";
  const isConfigured = clientId.length > 0 && clientSecret.length > 0;
  return { clientId, clientSecret, scopes: SCOPES, isConfigured };
}

export function buildGoogleAuthUrl(p: {
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
}): string {
  const u = new URL(AUTH_ENDPOINT);
  u.searchParams.set("client_id", p.clientId);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", p.redirectUri);
  u.searchParams.set("scope", SCOPES.join(" "));
  u.searchParams.set("state", p.state);
  u.searchParams.set("code_challenge", p.challenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("access_type", "offline"); // → refresh token
  u.searchParams.set("prompt", "consent"); // force la ré-émission du refresh token
  return u.toString();
}

export interface OAuthTokens {
  email: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export async function exchangeGoogleCodeForTokens(args: {
  clientId: string;
  clientSecret: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  now: number;
  fetchImpl?: typeof fetch;
}): Promise<OAuthTokens> {
  const fetchImpl = args.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    client_id: args.clientId,
    client_secret: args.clientSecret,
    grant_type: "authorization_code",
    code: args.code,
    redirect_uri: args.redirectUri,
    code_verifier: args.codeVerifier,
  });
  const res = await fetchImpl(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!res.ok) throw new Error(`Token exchange failed: ${res.status}`);
  const json = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    id_token?: string;
  };
  return {
    email: (json.id_token ? parseIdTokenEmail(json.id_token) : null) ?? "",
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? "",
    expiresAt: args.now + json.expires_in * 1000,
  };
}

export interface BeginResult {
  url: string;
  state: string;
}

export function beginGoogleOAuth(args: {
  store: PendingOAuthStore;
  clientId: string;
  redirectUri: string;
  cabinetId: string;
  now: number;
  verifier?: string;
  state?: string;
}): BeginResult {
  const verifier = args.verifier ?? generateVerifier();
  const state = args.state ?? generateVerifier();
  const challenge = challengeFromVerifier(verifier);
  args.store.prune(args.now);
  args.store.put(state, { verifier, cabinetId: args.cabinetId, createdAt: args.now });
  const url = buildGoogleAuthUrl({ clientId: args.clientId, redirectUri: args.redirectUri, state, challenge });
  return { url, state };
}

export async function completeGoogleOAuth(args: {
  store: PendingOAuthStore;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
  state: string;
  now: number;
  fetchImpl?: typeof fetch;
}): Promise<{ tokens: OAuthTokens; cabinetId: string }> {
  const pending = args.store.take(args.state, args.now);
  if (!pending) throw new Error("État OAuth invalide ou expiré.");
  const tokens = await exchangeGoogleCodeForTokens({
    clientId: args.clientId,
    clientSecret: args.clientSecret,
    code: args.code,
    codeVerifier: pending.verifier,
    redirectUri: args.redirectUri,
    now: args.now,
    ...(args.fetchImpl ? { fetchImpl: args.fetchImpl } : {}),
  });
  return { tokens, cabinetId: pending.cabinetId };
}

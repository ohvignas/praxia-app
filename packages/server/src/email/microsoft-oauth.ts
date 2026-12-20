// OAuth Microsoft 365 — flux web côté backend (PKCE, public client, sans secret).
//
// Pourquoi côté backend : le bouton « Connecter Microsoft 365 » doit marcher dans
// le navigateur (et dans l'app Electron) sans pont IPC. Le backend orchestre le
// PKCE, échange le code, et stocke le refresh token chiffré localement. Aucun
// token n'est exposé au renderer.
//
// Helpers PKCE/échange portés depuis packages/desktop/electron/email/ (chemin
// Electron loopback) — garder les deux en phase. La différence : ici le redirect
// pointe vers /v1/mail/oauth/microsoft/callback du backend, pas un serveur loopback.
import { createHash, randomBytes } from "node:crypto";

const AUTHORITY = "https://login.microsoftonline.com/common";
const AUTH_ENDPOINT = `${AUTHORITY}/oauth2/v2.0/authorize`;
const TOKEN_ENDPOINT = `${AUTHORITY}/oauth2/v2.0/token`;
// `openid` → id_token (préfère preferred_username = email). offline_access → refresh token.
const SCOPES = ["openid", "offline_access", "User.Read", "Mail.Read", "Mail.ReadWrite", "Mail.Send"];
const MS_CLIENT_ID_PLACEHOLDER = "REPLACE_WITH_AZURE_CLIENT_ID";
const PENDING_TTL_MS = 10 * 60 * 1000; // 10 min

function base64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function generateVerifier(): string {
  return base64url(randomBytes(32));
}

export function challengeFromVerifier(verifier: string): string {
  return base64url(createHash("sha256").update(verifier).digest());
}

export interface MicrosoftOauthConfig {
  clientId: string;
  authEndpoint: string;
  tokenEndpoint: string;
  scopes: string[];
  isConfigured: boolean;
}

export function microsoftOauthConfig(clientIdEnv: string | undefined): MicrosoftOauthConfig {
  const clientId = clientIdEnv ?? MS_CLIENT_ID_PLACEHOLDER;
  const isConfigured = clientId.length > 0 && clientId !== MS_CLIENT_ID_PLACEHOLDER;
  return { clientId, authEndpoint: AUTH_ENDPOINT, tokenEndpoint: TOKEN_ENDPOINT, scopes: SCOPES, isConfigured };
}

export interface AuthUrlParams {
  authEndpoint: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
  state: string;
  challenge: string;
}

export function buildAuthUrl(p: AuthUrlParams): string {
  const u = new URL(p.authEndpoint);
  u.searchParams.set("client_id", p.clientId);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", p.redirectUri);
  u.searchParams.set("scope", p.scopes.join(" "));
  u.searchParams.set("state", p.state);
  u.searchParams.set("code_challenge", p.challenge);
  u.searchParams.set("code_challenge_method", "S256");
  return u.toString();
}

export function parseIdTokenEmail(idToken: string): string | null {
  try {
    const parts = idToken.split(".");
    if (parts.length < 2 || !parts[1]) return null;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
      preferred_username?: string;
      email?: string;
      upn?: string;
    };
    return payload.preferred_username ?? payload.email ?? payload.upn ?? null;
  } catch {
    return null;
  }
}

export interface OAuthTokens {
  email: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export async function exchangeCodeForTokens(args: {
  tokenEndpoint: string;
  clientId: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
  now: number;
}): Promise<OAuthTokens> {
  const fetchImpl = args.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    client_id: args.clientId,
    grant_type: "authorization_code",
    code: args.code,
    redirect_uri: args.redirectUri,
    code_verifier: args.codeVerifier,
  });
  const res = await fetchImpl(args.tokenEndpoint, {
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

// --- État OAuth en attente (anti-CSRF + liaison cabinet) -----------------
// La requête /callback arrive depuis le navigateur (redirect 302 de Microsoft),
// SANS bearer. On lie donc l'échange au cabinet via le `state` opaque, généré et
// stocké côté backend au /start (authentifié). `state` est aléatoire 256 bits,
// usage unique, et expire (TTL). C'est la protection CSRF standard du flux OAuth.
interface PendingEntry {
  verifier: string;
  cabinetId: string;
  createdAt: number;
}

export class PendingOAuthStore {
  private readonly map = new Map<string, PendingEntry>();

  put(state: string, entry: PendingEntry): void {
    this.map.set(state, entry);
  }

  /** Retire et retourne l'entrée (usage unique). null si absente ou expirée. */
  take(state: string, now: number): PendingEntry | null {
    const e = this.map.get(state);
    if (!e) return null;
    this.map.delete(state);
    if (now - e.createdAt > PENDING_TTL_MS) return null;
    return e;
  }

  prune(now: number): void {
    for (const [state, e] of this.map) {
      if (now - e.createdAt > PENDING_TTL_MS) this.map.delete(state);
    }
  }

  get size(): number {
    return this.map.size;
  }
}

export interface BeginResult {
  url: string;
  state: string;
}

/** Démarre un flux OAuth : génère verifier/state, stocke l'attente, renvoie l'URL Microsoft. */
export function beginMicrosoftOAuth(args: {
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
  const url = buildAuthUrl({
    authEndpoint: AUTH_ENDPOINT,
    clientId: args.clientId,
    redirectUri: args.redirectUri,
    scopes: SCOPES,
    state,
    challenge,
  });
  return { url, state };
}

/** Termine un flux OAuth : valide le state, échange le code. Lève si state invalide/expiré. */
export async function completeMicrosoftOAuth(args: {
  store: PendingOAuthStore;
  clientId: string;
  redirectUri: string;
  code: string;
  state: string;
  now: number;
  fetchImpl?: typeof fetch;
}): Promise<{ tokens: OAuthTokens; cabinetId: string }> {
  const pending = args.store.take(args.state, args.now);
  if (!pending) throw new Error("État OAuth invalide ou expiré.");
  const tokens = await exchangeCodeForTokens({
    tokenEndpoint: TOKEN_ENDPOINT,
    clientId: args.clientId,
    code: args.code,
    codeVerifier: pending.verifier,
    redirectUri: args.redirectUri,
    now: args.now,
    ...(args.fetchImpl ? { fetchImpl: args.fetchImpl } : {}),
  });
  return { tokens, cabinetId: pending.cabinetId };
}

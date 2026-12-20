import { createHash, randomBytes } from "node:crypto";

function base64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Génère un code_verifier PKCE (base64url, ~43 chars depuis 32 octets). */
export function generateVerifier(): string {
  return base64url(randomBytes(32));
}

/** code_challenge = base64url(SHA256(verifier)) — méthode S256. */
export function challengeFromVerifier(verifier: string): string {
  return base64url(createHash("sha256").update(verifier).digest());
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

export interface CallbackResult {
  code?: string;
  state?: string;
  error?: string;
}

export function parseCallback(callbackUrl: string): CallbackResult {
  const u = new URL(callbackUrl);
  const result: CallbackResult = {};
  const code = u.searchParams.get("code");
  const state = u.searchParams.get("state");
  const error = u.searchParams.get("error");
  if (code) result.code = code;
  if (state) result.state = state;
  if (error) result.error = error;
  return result;
}

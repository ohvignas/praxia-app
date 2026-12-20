import { createServer } from "node:http";

import { type ExternalOpenResult, openExternalSafely } from "../external-links";

import { generateVerifier, challengeFromVerifier, buildAuthUrl, parseCallback } from "./oauth-pkce";

export const MS_CLIENT_ID_PLACEHOLDER = "REPLACE_WITH_AZURE_CLIENT_ID";
const AUTHORITY = "https://login.microsoftonline.com/common";
const AUTH_ENDPOINT = `${AUTHORITY}/oauth2/v2.0/authorize`;
const TOKEN_ENDPOINT = `${AUTHORITY}/oauth2/v2.0/token`;
// openid → id_token (preferred_username = email) ; sans lui, email "" → le serveur
// rejette /v1/mail/accounts/microsoft (zod .email()) avec un 400. offline_access → refresh token.
const SCOPES = ["openid", "Mail.Read", "Mail.ReadWrite", "Mail.Send", "offline_access", "User.Read"];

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
  now?: number;
}): Promise<OAuthTokens> {
  const fetchImpl = args.fetchImpl ?? fetch;
  const now = args.now ?? Date.now();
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
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    let reason = detail;
    try {
      const j = JSON.parse(detail) as { error?: string; error_description?: string };
      if (j.error) reason = j.error_description ? `${j.error}: ${j.error_description}` : j.error;
    } catch {
      /* body non-JSON → texte brut */
    }
    throw new Error(`Token exchange failed: ${res.status}${reason ? ` — ${reason}` : ""}`);
  }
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
    expiresAt: now + json.expires_in * 1000,
  };
}

export interface OAuthRunDeps {
  /** Annulation externe (bouton « Annuler » du renderer). */
  signal?: AbortSignal;
  /** Ouverture du navigateur système ; injectable pour les tests. Défaut : openExternalSafely (règle des liens externes). */
  openExternal?: (url: string) => Promise<ExternalOpenResult>;
}

// Orchestration interactive (Electron main). Ouvre le navigateur système, écoute
// le redirect loopback, échange le code. NON couvert par les tests unitaires
// (navigateur réel) ; activé seulement si isConfigured. Annulable via deps.signal.
export async function runMicrosoftOAuth(
  clientIdEnv: string | undefined,
  deps: OAuthRunDeps = {},
): Promise<OAuthTokens> {
  const cfg = microsoftOauthConfig(clientIdEnv);
  if (!cfg.isConfigured) throw new Error("PRAXIA_MS_CLIENT_ID non configuré (placeholder).");
  const { signal } = deps;
  // Confiance OAuth du principal : l'URL d'autorisation est construite ici (jamais par window.open).
  const openExternal = deps.openExternal ?? ((url: string) => openExternalSafely(url, null, "oauth-authorize"));
  if (signal?.aborted) throw new Error("OAuth annulé");
  const verifier = generateVerifier();
  const challenge = challengeFromVerifier(verifier);
  const state = generateVerifier();

  return new Promise<OAuthTokens>((resolve, reject) => {
    let settled = false;
    const server = createServer((req, res) => {
      const cb = parseCallback(`http://localhost${req.url ?? ""}`);
      if (!cb.code && !cb.error) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        "<html><body style='font-family:system-ui;padding:40px'>Connexion Praxia terminée. Vous pouvez fermer cet onglet.</body></html>",
      );
      if (cb.error || cb.state !== state || !cb.code) {
        finish(() => reject(new Error(`OAuth refusé: ${cb.error ?? "state mismatch"}`)));
        return;
      }
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      exchangeCodeForTokens({
        tokenEndpoint: cfg.tokenEndpoint,
        clientId: cfg.clientId,
        code: cb.code,
        codeVerifier: verifier,
        redirectUri: `http://localhost:${port}/`,
      })
        .then((t) => finish(() => resolve(t)))
        .catch((e) => finish(() => reject(e instanceof Error ? e : new Error(String(e)))));
    });

    const onAbort = () => finish(() => reject(new Error("OAuth annulé")));
    const timer = setTimeout(() => finish(() => reject(new Error("OAuth timeout"))), 300_000);
    timer.unref();

    function finish(act: () => void) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      server.close();
      act();
    }

    signal?.addEventListener("abort", onAbort, { once: true });
    server.listen(0, "localhost", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      const redirectUri = `http://localhost:${port}/`;
      const authUrl = buildAuthUrl({
        authEndpoint: cfg.authEndpoint,
        clientId: cfg.clientId,
        redirectUri,
        scopes: cfg.scopes,
        state,
        challenge,
      });
      // Navigateur non ouvert (annulé, refusé, erreur) : flux abandonné, pas d'attente du délai de 5 min.
      void Promise.resolve()
        .then(() => openExternal(authUrl))
        .then(
          (result) => {
            if (result !== "opened") finish(() => reject(new Error(`OAuth : navigateur non ouvert (${result})`)));
          },
          () => finish(() => reject(new Error("OAuth : navigateur non ouvert"))),
        );
    });
  });
}

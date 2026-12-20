import { createServer } from "node:http";

import { type ExternalOpenResult, openExternalSafely } from "../external-links";

import { generateVerifier, challengeFromVerifier, parseCallback } from "./oauth-pkce";
import { exchangeCodeForTokens, type OAuthTokens } from "./microsoft-oauth";

export const GOOGLE_CLIENT_ID_PLACEHOLDER = "REPLACE_WITH_GOOGLE_CLIENT_ID";
const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const SCOPES = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.send",
  "openid",
  "email",
];

export interface GoogleOauthConfig {
  clientId: string;
  tokenEndpoint: string;
  scopes: string[];
  isConfigured: boolean;
}

export function googleOauthConfig(clientIdEnv: string | undefined): GoogleOauthConfig {
  const clientId = clientIdEnv ?? GOOGLE_CLIENT_ID_PLACEHOLDER;
  const isConfigured = clientId.length > 0 && clientId !== GOOGLE_CLIENT_ID_PLACEHOLDER;
  return { clientId, tokenEndpoint: TOKEN_ENDPOINT, scopes: SCOPES, isConfigured };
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
  u.searchParams.set("access_type", "offline");
  u.searchParams.set("prompt", "consent");
  return u.toString();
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
export async function runGoogleOAuth(
  clientIdEnv: string | undefined,
  deps: OAuthRunDeps = {},
): Promise<OAuthTokens> {
  const cfg = googleOauthConfig(clientIdEnv);
  if (!cfg.isConfigured) throw new Error("PRAXIA_GOOGLE_CLIENT_ID non configuré (placeholder).");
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
      const cb = parseCallback(`http://127.0.0.1${req.url ?? ""}`);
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
        redirectUri: `http://127.0.0.1:${port}/callback`,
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
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      const authUrl = buildGoogleAuthUrl({
        clientId: cfg.clientId,
        redirectUri: `http://127.0.0.1:${port}/callback`,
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

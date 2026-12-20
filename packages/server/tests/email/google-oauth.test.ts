import { describe, it, expect } from "vitest";
import {
  googleOauthConfig,
  beginGoogleOAuth,
  completeGoogleOAuth,
} from "../../src/email/google-oauth.js";
import { challengeFromVerifier, PendingOAuthStore } from "../../src/email/microsoft-oauth.js";

const REDIRECT = "http://localhost:3001/v1/mail/oauth/google/callback";

describe("googleOauthConfig", () => {
  it("non configuré sans client id OU sans secret", () => {
    expect(googleOauthConfig(undefined, undefined).isConfigured).toBe(false);
    expect(googleOauthConfig("id", undefined).isConfigured).toBe(false);
    expect(googleOauthConfig(undefined, "secret").isConfigured).toBe(false);
    expect(googleOauthConfig("", "secret").isConfigured).toBe(false);
  });
  it("configuré avec id ET secret", () => {
    expect(googleOauthConfig("id", "secret").isConfigured).toBe(true);
  });
});

describe("beginGoogleOAuth", () => {
  it("URL Google avec PKCE S256, access_type=offline, prompt=consent", () => {
    const store = new PendingOAuthStore();
    const { url } = beginGoogleOAuth({
      store, clientId: "cid", redirectUri: REDIRECT, cabinetId: "cab-1", now: 0, verifier: "V", state: "S",
    });
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(u.searchParams.get("client_id")).toBe("cid");
    expect(u.searchParams.get("redirect_uri")).toBe(REDIRECT);
    expect(u.searchParams.get("state")).toBe("S");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    // PKCE partagé avec le module Microsoft (même primitive).
    expect(u.searchParams.get("code_challenge")).toBe(challengeFromVerifier("V"));
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("prompt")).toBe("consent");
    expect(u.searchParams.get("scope")).toContain("gmail.send");
    expect(store.size).toBe(1);
  });
});

describe("completeGoogleOAuth", () => {
  function capturingFetch(captured: { body?: string }): typeof fetch {
    return ((_url: string, init?: RequestInit) => {
      captured.body = typeof init?.body === "string" ? init.body : "";
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ access_token: "AT", refresh_token: "RT", expires_in: 3599 }),
      } as unknown as Response);
    }) as typeof fetch;
  }

  it("échange le code AVEC client_secret et renvoie le cabinet", async () => {
    const store = new PendingOAuthStore();
    beginGoogleOAuth({ store, clientId: "cid", redirectUri: REDIRECT, cabinetId: "cab-7", now: 0, state: "S", verifier: "V" });
    const captured: { body?: string } = {};
    const { tokens, cabinetId } = await completeGoogleOAuth({
      store, clientId: "cid", clientSecret: "sekret", redirectUri: REDIRECT, code: "CODE", state: "S", now: 1000,
      fetchImpl: capturingFetch(captured),
    });
    expect(cabinetId).toBe("cab-7");
    expect(tokens.refreshToken).toBe("RT");
    expect(tokens.expiresAt).toBe(1000 + 3599 * 1000);
    // Google exige le client_secret dans le corps de l'échange.
    expect(captured.body).toContain("client_secret=sekret");
    expect(captured.body).toContain("code_verifier=V");
  });

  it("rejette un state inconnu", async () => {
    const store = new PendingOAuthStore();
    await expect(
      completeGoogleOAuth({ store, clientId: "c", clientSecret: "s", redirectUri: REDIRECT, code: "C", state: "nope", now: 0, fetchImpl: capturingFetch({}) }),
    ).rejects.toThrow(/invalide|expiré/i);
  });

  it("state usage unique", async () => {
    const store = new PendingOAuthStore();
    beginGoogleOAuth({ store, clientId: "c", redirectUri: REDIRECT, cabinetId: "cab-1", now: 0, state: "S", verifier: "V" });
    await completeGoogleOAuth({ store, clientId: "c", clientSecret: "s", redirectUri: REDIRECT, code: "C1", state: "S", now: 0, fetchImpl: capturingFetch({}) });
    await expect(
      completeGoogleOAuth({ store, clientId: "c", clientSecret: "s", redirectUri: REDIRECT, code: "C2", state: "S", now: 0, fetchImpl: capturingFetch({}) }),
    ).rejects.toThrow(/invalide|expiré/i);
  });
});

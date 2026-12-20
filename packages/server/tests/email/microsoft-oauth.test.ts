import { describe, it, expect } from "vitest";
import {
  microsoftOauthConfig,
  challengeFromVerifier,
  PendingOAuthStore,
  beginMicrosoftOAuth,
  completeMicrosoftOAuth,
} from "../../src/email/microsoft-oauth.js";

const REDIRECT = "http://localhost:3001/v1/mail/oauth/microsoft/callback";

describe("microsoftOauthConfig", () => {
  it("non configuré sans client id", () => {
    expect(microsoftOauthConfig(undefined).isConfigured).toBe(false);
    expect(microsoftOauthConfig("").isConfigured).toBe(false);
  });
  it("configuré avec un client id réel", () => {
    expect(microsoftOauthConfig("f5178016-aaaa").isConfigured).toBe(true);
  });
});

describe("beginMicrosoftOAuth", () => {
  it("renvoie une URL Microsoft avec PKCE S256, state, redirect_uri, et stocke l'attente", () => {
    const store = new PendingOAuthStore();
    const { url } = beginMicrosoftOAuth({
      store,
      clientId: "cid-123",
      redirectUri: REDIRECT,
      cabinetId: "cab-1",
      now: 1000,
      verifier: "verif-abc",
      state: "state-xyz",
    });
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    expect(u.searchParams.get("client_id")).toBe("cid-123");
    expect(u.searchParams.get("response_type")).toBe("code");
    expect(u.searchParams.get("redirect_uri")).toBe(REDIRECT);
    expect(u.searchParams.get("state")).toBe("state-xyz");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("code_challenge")).toBe(challengeFromVerifier("verif-abc"));
    expect(u.searchParams.get("scope")).toContain("offline_access");
    expect(store.size).toBe(1);
  });
});

describe("completeMicrosoftOAuth", () => {
  function fakeTokenFetch(): typeof fetch {
    return (() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          access_token: "AT",
          refresh_token: "RT",
          expires_in: 3600,
        }),
      } as unknown as Response));
  }

  it("échange le code pour un state valide et renvoie le cabinet lié", async () => {
    const store = new PendingOAuthStore();
    beginMicrosoftOAuth({ store, clientId: "cid", redirectUri: REDIRECT, cabinetId: "cab-9", now: 0, state: "S", verifier: "V" });
    const { tokens, cabinetId } = await completeMicrosoftOAuth({
      store,
      clientId: "cid",
      redirectUri: REDIRECT,
      code: "CODE",
      state: "S",
      now: 1000,
      fetchImpl: fakeTokenFetch(),
    });
    expect(cabinetId).toBe("cab-9");
    expect(tokens.accessToken).toBe("AT");
    expect(tokens.refreshToken).toBe("RT");
    expect(tokens.expiresAt).toBe(1000 + 3600 * 1000);
  });

  it("rejette un state inconnu (anti-CSRF)", async () => {
    const store = new PendingOAuthStore();
    await expect(
      completeMicrosoftOAuth({ store, clientId: "cid", redirectUri: REDIRECT, code: "CODE", state: "unknown", now: 0, fetchImpl: fakeTokenFetch() }),
    ).rejects.toThrow(/invalide|expiré/i);
  });

  it("state à usage unique : le second échange échoue", async () => {
    const store = new PendingOAuthStore();
    beginMicrosoftOAuth({ store, clientId: "cid", redirectUri: REDIRECT, cabinetId: "cab-1", now: 0, state: "S", verifier: "V" });
    await completeMicrosoftOAuth({ store, clientId: "cid", redirectUri: REDIRECT, code: "C1", state: "S", now: 0, fetchImpl: fakeTokenFetch() });
    await expect(
      completeMicrosoftOAuth({ store, clientId: "cid", redirectUri: REDIRECT, code: "C2", state: "S", now: 0, fetchImpl: fakeTokenFetch() }),
    ).rejects.toThrow(/invalide|expiré/i);
  });

  it("rejette un state expiré (TTL dépassé)", async () => {
    const store = new PendingOAuthStore();
    beginMicrosoftOAuth({ store, clientId: "cid", redirectUri: REDIRECT, cabinetId: "cab-1", now: 0, state: "S", verifier: "V" });
    await expect(
      completeMicrosoftOAuth({ store, clientId: "cid", redirectUri: REDIRECT, code: "C", state: "S", now: 11 * 60 * 1000, fetchImpl: fakeTokenFetch() }),
    ).rejects.toThrow(/invalide|expiré/i);
  });
});

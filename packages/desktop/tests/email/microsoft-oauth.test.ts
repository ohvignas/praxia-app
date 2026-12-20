import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, it, expect, vi } from "vitest";
import { shell } from "electron";

// Le mock ne sert qu'à satisfaire l'import de « electron » (binaire absent en CI) :
// openExternal lève si on l'appelle, il ne peut donc jamais masquer un vrai appel au navigateur.
vi.mock("electron", () => ({
  shell: {
    openExternal: vi.fn(() => {
      throw new Error("shell.openExternal ne doit pas être appelé par ces tests");
    }),
  },
}));
import { microsoftOauthConfig, MS_CLIENT_ID_PLACEHOLDER, parseIdTokenEmail, exchangeCodeForTokens, runMicrosoftOAuth } from "../../electron/email/microsoft-oauth";

describe("microsoft-oauth config gating", () => {
  it("isConfigured=false avec le placeholder ou vide", () => {
    expect(microsoftOauthConfig(undefined).isConfigured).toBe(false);
    expect(microsoftOauthConfig(MS_CLIENT_ID_PLACEHOLDER).isConfigured).toBe(false);
    expect(microsoftOauthConfig("").isConfigured).toBe(false);
  });
  it("isConfigured=true avec un vrai clientId + scopes mail", () => {
    const cfg = microsoftOauthConfig("real-client-123");
    expect(cfg.isConfigured).toBe(true);
    expect(cfg.clientId).toBe("real-client-123");
    expect(cfg.scopes).toContain("Mail.Read");
    expect(cfg.scopes).toContain("offline_access");
    // openid requis : sans lui, Microsoft ne renvoie pas d'id_token → email "" →
    // le serveur rejette la création du compte (zod .email()) avec un 400.
    expect(cfg.scopes).toContain("openid");
  });
});

describe("parseIdTokenEmail", () => {
  it("extrait l'email d'un id_token JWT (claim preferred_username/email)", () => {
    const payload = { preferred_username: "h@b.fr", email: "h@b.fr" };
    const b64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const jwt = `header.${b64}.sig`;
    expect(parseIdTokenEmail(jwt)).toBe("h@b.fr");
  });
  it("renvoie null si pas parsable", () => {
    expect(parseIdTokenEmail("garbage")).toBeNull();
  });
});

describe("exchangeCodeForTokens", () => {
  it("POST le token endpoint et mappe la réponse", async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ access_token: "AT", refresh_token: "RT", expires_in: 3600, id_token: `h.${Buffer.from(JSON.stringify({ preferred_username: "h@b.fr" })).toString("base64url")}.s` }), { status: 200, headers: { "Content-Type": "application/json" } })) as typeof fetch;
    const out = await exchangeCodeForTokens({ tokenEndpoint: "https://login.microsoftonline.com/common/oauth2/v2.0/token", clientId: "c", code: "code", codeVerifier: "v", redirectUri: "http://localhost:1/cb", fetchImpl, now: 1000 });
    expect(out.email).toBe("h@b.fr");
    expect(out.accessToken).toBe("AT");
    expect(out.refreshToken).toBe("RT");
    expect(out.expiresAt).toBe(1000 + 3600 * 1000);
  });
  it("inclut le error/error_description du body dans l'erreur sur 400 (diagnostic)", async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ error: "redirect_uri_mismatch", error_description: "Bad Request" }), { status: 400, headers: { "Content-Type": "application/json" } })) as typeof fetch;
    await expect(
      exchangeCodeForTokens({ tokenEndpoint: "https://t", clientId: "c", code: "code", codeVerifier: "v", redirectUri: "http://localhost:1/cb", fetchImpl }),
    ).rejects.toThrow(/redirect_uri_mismatch/);
  });
});

describe("garde navigateur", () => {
  it("shell.openExternal n'a jamais été appelé", () => {
    expect(shell.openExternal).not.toHaveBeenCalled();
  });
});

describe("runMicrosoftOAuth : navigateur non ouvert ⇒ flux abandonné (pas d'attente de 5 min)", () => {
  it.each(["canceled", "refused"] as const)("ouverture « %s » : rejet immédiat, serveur local fermé", async (result) => {
    const openExternal = vi.fn(async () => result);
    const started = Date.now();
    await expect(runMicrosoftOAuth("00000000-0000-0000-0000-000000000000", { openExternal })).rejects.toThrow(/navigateur/);
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("ouverture qui lève : rejet immédiat", async () => {
    await expect(
      runMicrosoftOAuth("00000000-0000-0000-0000-000000000000", { openExternal: vi.fn(async () => Promise.reject(new Error("EIO"))) }),
    ).rejects.toThrow(/navigateur/);
  });

  it("ouverture par défaut : règle des liens avec la confiance OAuth du principal", () => {
    const code = readFileSync(path.resolve(__dirname, "../../electron/email/microsoft-oauth.ts"), "utf8");
    expect(code).toContain('openExternalSafely(url, null, "oauth-authorize")');
  });
});

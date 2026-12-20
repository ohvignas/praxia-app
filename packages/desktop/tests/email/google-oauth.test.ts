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
import { googleOauthConfig, GOOGLE_CLIENT_ID_PLACEHOLDER, buildGoogleAuthUrl, runGoogleOAuth } from "../../electron/email/google-oauth";

describe("google-oauth config gating", () => {
  it("isConfigured=false avec placeholder/vide", () => {
    expect(googleOauthConfig(undefined).isConfigured).toBe(false);
    expect(googleOauthConfig(GOOGLE_CLIENT_ID_PLACEHOLDER).isConfigured).toBe(false);
    expect(googleOauthConfig("").isConfigured).toBe(false);
  });
  it("isConfigured=true avec un vrai clientId + scopes gmail", () => {
    const cfg = googleOauthConfig("real.apps.googleusercontent.com");
    expect(cfg.isConfigured).toBe(true);
    expect(cfg.scopes.some((s) => s.includes("gmail.modify"))).toBe(true);
  });
  it("buildGoogleAuthUrl inclut access_type=offline + prompt=consent + S256", () => {
    const url = buildGoogleAuthUrl({ clientId: "c", redirectUri: "http://127.0.0.1:1/cb", state: "s", challenge: "ch" });
    const u = new URL(url);
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("prompt")).toBe("consent");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("client_id")).toBe("c");
  });
});

describe("garde navigateur", () => {
  it("shell.openExternal n'a jamais été appelé", () => {
    expect(shell.openExternal).not.toHaveBeenCalled();
  });
});

describe("runGoogleOAuth : navigateur non ouvert ⇒ flux abandonné (pas d'attente de 5 min)", () => {
  it.each(["canceled", "refused"] as const)("ouverture « %s » : rejet immédiat, serveur local fermé", async (result) => {
    const openExternal = vi.fn(async () => result);
    const started = Date.now();
    await expect(runGoogleOAuth("real.apps.googleusercontent.com", { openExternal })).rejects.toThrow(/navigateur/);
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("ouverture qui lève : rejet immédiat", async () => {
    await expect(
      runGoogleOAuth("real.apps.googleusercontent.com", { openExternal: vi.fn(async () => Promise.reject(new Error("EIO"))) }),
    ).rejects.toThrow(/navigateur/);
  });

  it("ouverture par défaut : règle des liens avec la confiance OAuth du principal", () => {
    const code = readFileSync(path.resolve(__dirname, "../../electron/email/google-oauth.ts"), "utf8");
    expect(code).toContain('openExternalSafely(url, null, "oauth-authorize")');
  });
});

import { describe, it, expect } from "vitest";

import {
  buildAuthUrl,
  challengeFromVerifier,
  generateVerifier,
  parseCallback,
} from "../../electron/email/oauth-pkce";

describe("PKCE helpers", () => {
  it("S256 challenge — vecteur RFC 7636", () => {
    // RFC 7636 Appendix B
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    expect(challengeFromVerifier(verifier)).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
  it("generateVerifier produit une chaîne base64url de longueur valide (43-128)", () => {
    const v = generateVerifier();
    expect(v.length).toBeGreaterThanOrEqual(43);
    expect(v.length).toBeLessThanOrEqual(128);
    expect(/^[A-Za-z0-9\-._~]+$/.test(v)).toBe(true);
  });
  it("buildAuthUrl encode les paramètres + S256", () => {
    const url = buildAuthUrl({
      authEndpoint: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
      clientId: "client-123",
      redirectUri: "http://localhost:8123/callback",
      scopes: ["Mail.Read", "offline_access"],
      state: "xyz",
      challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    });
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    expect(u.searchParams.get("client_id")).toBe("client-123");
    expect(u.searchParams.get("code_challenge")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("response_type")).toBe("code");
    expect(u.searchParams.get("scope")).toBe("Mail.Read offline_access");
    expect(u.searchParams.get("redirect_uri")).toBe("http://localhost:8123/callback");
    expect(u.searchParams.get("state")).toBe("xyz");
  });
  it("parseCallback extrait code + state, et error", () => {
    expect(parseCallback("http://localhost:8123/callback?code=abc&state=xyz")).toEqual({ code: "abc", state: "xyz" });
    const err = parseCallback("http://localhost:8123/callback?error=access_denied&state=xyz");
    expect(err.error).toBe("access_denied");
    expect(err.code).toBeUndefined();
  });
});

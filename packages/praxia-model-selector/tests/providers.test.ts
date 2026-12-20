import { describe, expect, it } from "vitest";
import { ONLINE_PROVIDERS, onlineProviderForBaseUrl, onlineProviderPolicy } from "../src/providers.js";

describe("fiche fournisseur OpenRouter", () => {
  it("porte ses deux hôtes, sa politique, sa source et sa date de lecture", () => {
    const p = ONLINE_PROVIDERS.openrouter;
    expect(p.id).toBe("openrouter");
    expect(p.baseUrl).toBe("https://openrouter.ai/api/v1");
    expect(p.euBaseUrl).toBe("https://eu.openrouter.ai/api/v1");
    expect(p.policy).toEqual({
      zdr: true,
      dataCollection: "deny",
      headers: { "HTTP-Referer": "https://praxia.illith.com", "X-Title": "Praxia" },
    });
    expect(p.source).toMatch(/^https:\/\/openrouter\.ai\//);
    expect(p.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("fiches branchées seulement : aucune fiche « à remplir » (Anthropic, Gemini, Autre : T2/T3)", () => {
    for (const id of Object.keys(ONLINE_PROVIDERS)) expect(["mistral", "scaleway", "ovhcloud", "infomaniak", "openrouter", "openai"]).toContain(id);
  });
});

describe("onlineProviderForBaseUrl", () => {
  it("reconnaît les deux hôtes OpenRouter, barre oblique finale tolérée", () => {
    expect(onlineProviderForBaseUrl("https://openrouter.ai/api/v1")).toBe("openrouter");
    expect(onlineProviderForBaseUrl("https://eu.openrouter.ai/api/v1/")).toBe("openrouter");
  });

  it("tout autre hôte n'est pas vérifié", () => {
    expect(onlineProviderForBaseUrl("https://llm.exemple.test/v1")).toBe("unverified");
    expect(onlineProviderForBaseUrl("https://openrouter.ai.exemple.test/api/v1")).toBe("unverified");
    expect(onlineProviderForBaseUrl("http://openrouter.ai/api/v1")).toBe("unverified");
  });
});

describe("onlineProviderPolicy", () => {
  it("politique de la fiche pour OpenRouter, aucune pour un fournisseur non vérifié", () => {
    expect(onlineProviderPolicy("openrouter")).toBe(ONLINE_PROVIDERS.openrouter.policy);
    expect(onlineProviderPolicy("unverified")).toBeNull();
  });
});

describe("onlineProviderForBaseUrl — comparaison sur l'URL analysée", () => {
  it("casse de l'hôte, port par défaut et slash final normalisés", () => {
    for (const url of [
      "https://OpenRouter.AI/api/v1",
      "https://openrouter.ai:443/api/v1",
      "https://openrouter.ai/api/v1///",
      " https://EU.openrouter.ai/api/v1/ ",
    ]) {
      expect(onlineProviderForBaseUrl(url)).toBe("openrouter");
    }
  });

  it("autre schéma, port, chemin, identifiants ou hôte piégé : non vérifié", () => {
    for (const url of [
      "http://openrouter.ai/api/v1",
      "https://openrouter.ai:8443/api/v1",
      "https://openrouter.ai/api/v2",
      "https://user@openrouter.ai/api/v1",
      "https://openrouter.ai.evil.com/api/v1",
      "https://openrouter.ai/api/v1?x=1",
      "pas une url",
    ]) {
      expect(onlineProviderForBaseUrl(url)).toBe("unverified");
    }
  });
});

describe("onlineProviderPolicy — fournisseur inconnu", () => {
  it("erreur claire, pas un TypeError", () => {
    for (const ref of ["anthropic", "constructor", "__proto__"]) {
      expect(() => onlineProviderPolicy(ref as never)).toThrow(/fournisseur inconnu/);
    }
  });
});

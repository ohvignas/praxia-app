import { describe, expect, it } from "vitest";
import {
  EUR_USD_RATE,
  PRICE_TIER_THRESHOLDS_USD,
  chatModelStorageBytes,
  isForbiddenOnlineModelId,
  priceTierOf,
  staticModelsFor,
} from "../src/online-models.js";

describe("indicateur de prix ($ / $$ / $$$)", () => {
  it("seuils écrits : coût mixte (3×entrée + sortie)/4 en $/M ; $ < 0,50 ; $$ 0,50–2 ; $$$ > 2", () => {
    expect(PRICE_TIER_THRESHOLDS_USD).toEqual({ cheapBelow: 0.5, expensiveAbove: 2 });
    expect(priceTierOf({ input: 0.4, output: 0.6, currency: "USD" })).toBe("$"); // 0,45
    expect(priceTierOf({ input: 0.5, output: 0.5, currency: "USD" })).toBe("$$"); // 0,50 pile
    expect(priceTierOf({ input: 2, output: 2, currency: "USD" })).toBe("$$"); // 2 pile
    expect(priceTierOf({ input: 2, output: 2.1, currency: "USD" })).toBe("$$$");
  });

  it("prix en euros convertis au taux BCE daté avant comparaison", () => {
    expect(EUR_USD_RATE.value).toBe(1.0963);
    expect(EUR_USD_RATE.date).toBe("2026-11-24");
    // 0,40 € mixte → 0,4385 $ : « $ » ; 0,46 € mixte → 0,504 $ : « $$ »
    expect(priceTierOf({ input: 0.4, output: 0.4, currency: "EUR" })).toBe("$");
    expect(priceTierOf({ input: 0.46, output: 0.46, currency: "EUR" })).toBe("$$");
  });

  it("prix inconnu : aucun indicateur", () => {
    expect(priceTierOf(null)).toBeNull();
  });
});

describe("table Mistral", () => {
  it("aucun prix inventé : la liste vient de l'API /models du fournisseur", () => {
    const t = staticModelsFor("mistral");
    expect(t.models).toEqual([]);
    expect(t.readAt).toBe("2026-11-25");
  });
});

describe("identifiants refusés (recherche web intégrée, routage automatique)", () => {
  it("refuse search, :online, @preset, openrouter/auto, deep-research, embeddings", () => {
    for (const id of ["x-search-preview", "m:online", "@preset/a", "openrouter/auto", "o-deep-research", "mistral-embed"]) {
      expect(isForbiddenOnlineModelId(id)).toBe(true);
    }
    expect(isForbiddenOnlineModelId("mistral-small-latest")).toBe(false);
  });

  // M2 (relecture de sécurité de #653) : un modèle qui cherche lui-même sur le web enverrait la question à un moteur
  // de recherche hors du contrôle de Praxia. Refusé par son nom, quel que soit le fournisseur.
  it.each([
    "perplexity/sonar",
    "perplexity/sonar-pro",
    "perplexity/sonar-reasoning-pro",
    "perplexity/r1-1776",
    "sonar",
    "sonar-pro",
    "SONAR-Deep-Research",
    "vendor/llama-3.1-sonar-large-128k-online",
    "pplx-70b-online",
    "pplx-7b-chat",
    "vendor/model-online",
    "vendor/model:web",
    "vendor/model-web-search",
    "vendor/model-websearch",
    "vendor/model-grounded",
    "vendor/model-with-grounding",
    "vendor/model-browsing",
  ])("refuse un modèle qui cherche lui-même sur le web : %s", (id) => {
    expect(isForbiddenOnlineModelId(id)).toBe(true);
  });

  it.each([
    "mistral-small-latest",
    "mistral-large-2411",
    "qwen/qwen3.8-27b",
    "qwen/qwen4-35b-a3b",
    "gpt-5-nano",
    "vendor/Perso-7B",
    "llama-3.3-70b-instruct",
    "sonnet-like-model",
    "vendor/resonar-7b",
    "vendor/webster-7b",
    "vendor/onlinear-7b",
    "deepseek-r1-distill-llama-70b",
  ])("ne refuse pas un modèle de conversation ordinaire : %s", (id) => {
    expect(isForbiddenOnlineModelId(id)).toBe(false);
  });
});

describe("espace disque du modèle de conversation", () => {
  it("0 octet quand un fournisseur en ligne est choisi", () => {
    expect(chatModelStorageBytes({ kind: "online", providerId: "mistral" })).toBe(0);
  });
  it("taille du modèle local sinon", () => {
    expect(chatModelStorageBytes({ kind: "local", bytes: 4_000_000_000 })).toBe(4_000_000_000);
  });
});

describe("table OpenRouter (source unique des 3 modèles figés)", () => {
  it("les 3 modèles à point d'accès zéro-rétention, Qwen4 35B A3B en tête et par défaut, Qwen3.8 27B gardé en repli", () => {
    const t = staticModelsFor("openrouter");
    expect(t.models.map((m) => m.id)).toEqual(["qwen/qwen4-35b-a3b", "qwen/qwen3.8-27b", "qwen/qwen3.6-35b-a3b"]);
    expect(t.defaultModelId).toBe("qwen/qwen4-35b-a3b");
    // L'accueil présélectionne le premier modèle de la liste : il doit rester le modèle par défaut.
    expect(t.models[0]?.id).toBe(t.defaultModelId);
    expect(t.models.filter((m) => m.label.includes("(recommandé)")).map((m) => m.id)).toEqual([t.defaultModelId]);
    expect(t.readAt).toBe("2026-12-06");
  });

  it("Qwen4 35B A3B : contexte, prix et niveaux de réflexion relevés", () => {
    const m = staticModelsFor("openrouter").models[0]!;
    // Dernière valeur connue hors ligne : la plus petite fenêtre des hébergeurs, acceptée par tous.
    expect(m).toMatchObject({ contextTokens: 500_000, price: { input: 0.06, output: 0.36, currency: "USD" } });
    expect(priceTierOf(m.price)).toBe("$");
    expect(m.reasoningEfforts).toEqual(["none", "low", "high", "xhigh"]);
  });

  it("replis hors ligne : Qwen3.8 à 65 536, Qwen3.6 à 256 000", () => {
    const tokens = Object.fromEntries(staticModelsFor("openrouter").models.map((m) => [m.id, m.contextTokens]));
    expect(tokens).toMatchObject({ "qwen/qwen3.8-27b": 65_536, "qwen/qwen3.6-35b-a3b": 256_000 });
  });

  it("qwen4-max absent : aucun hébergeur zéro-rétention", () => {
    expect(staticModelsFor("openrouter").models.map((m) => m.id)).not.toContain("qwen/qwen4-max");
  });
});

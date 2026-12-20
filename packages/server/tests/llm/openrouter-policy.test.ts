import { describe, expect, it } from "vitest";
import { ONLINE_PROVIDERS } from "@praxia/model-selector";
import { DEFAULT_ONLINE_MODEL_ID, ONLINE_MODEL_IDS, onlineReasoningEffort, withOnlinePolicy } from "../../src/llm/openrouter.js";

const POLICY = ONLINE_PROVIDERS.openrouter.policy;

describe("withOnlinePolicy", () => {
  it("demande data_collection=deny ET zdr=true à OpenRouter", () => {
    const body = withOnlinePolicy({ model: "qwen/qwen3.8-27b" }, {}, POLICY);
    expect(body.provider).toEqual({ data_collection: "deny", zdr: true });
  });

  it("garde les préférences fournisseur déjà présentes", () => {
    const body = withOnlinePolicy({ model: "m", provider: { sort: "price" } }, {}, POLICY);
    expect(body.provider).toEqual({ sort: "price", data_collection: "deny", zdr: true });
  });

  it("un `provider` déjà présent ne l'emporte JAMAIS sur deny et zdr", () => {
    const body = withOnlinePolicy({ model: "m", provider: { data_collection: "allow", zdr: false, sort: "price" } }, {}, POLICY);
    expect(body.provider).toEqual({ sort: "price", data_collection: "deny", zdr: true });
  });

  it("palier normal demandé : les paliers « priority », plus chers, ne sont pas choisis ; un palier déjà posé est remplacé", () => {
    expect(withOnlinePolicy({ model: "qwen/qwen4-35b-a3b" }, {}, POLICY)).toMatchObject({ service_tier: "default" });
    expect(withOnlinePolicy({ model: "m", service_tier: "priority" }, {}, POLICY)).toMatchObject({ service_tier: "default" });
    const { policy } = ONLINE_PROVIDERS.mistral;
    expect(withOnlinePolicy({ model: "m" }, {}, policy)).toEqual({ model: "m" });
  });

  it("sans variable d'environnement : aucun champ reasoning (défaut du modèle)", () => {
    const body = withOnlinePolicy({ model: "m" }, {}, POLICY) as Record<string, unknown>;
    expect(body).not.toHaveProperty("reasoning");
  });

  it("PRAXIA_ONLINE_REASONING_EFFORT=medium → reasoning.effort=medium", () => {
    const body = withOnlinePolicy({ model: "m" }, { PRAXIA_ONLINE_REASONING_EFFORT: "medium" }, POLICY) as Record<string, unknown>;
    expect(body.reasoning).toEqual({ effort: "medium" });
  });
});

describe("withOnlinePolicy — reasoning existant", () => {
  it("fusionne l'effort avec un objet reasoning déjà présent", () => {
    const body = withOnlinePolicy({ model: "m", reasoning: { exclude: true } }, { PRAXIA_ONLINE_REASONING_EFFORT: "low" }, POLICY) as Record<string, unknown>;
    expect(body.reasoning).toEqual({ exclude: true, effort: "low" });
  });
});

describe("withOnlinePolicy — niveaux de réflexion acceptés par Qwen4 35B A3B", () => {
  const send = (effort: string, extra: Record<string, unknown> = {}) =>
    withOnlinePolicy({ model: "qwen/qwen4-35b-a3b", ...extra }, { PRAXIA_ONLINE_REASONING_EFFORT: effort }, POLICY) as Record<string, unknown>;

  it.each(["none", "low", "high", "xhigh"])("%s accepté : envoyé tel quel", (effort) => {
    expect(send(effort).reasoning).toEqual({ effort });
  });

  it.each(["medium", "minimal"])("%s non accepté : non envoyé (défaut du modèle), politique zéro-rétention inchangée", (effort) => {
    const body = send(effort);
    expect(body).not.toHaveProperty("reasoning");
    expect(body.provider).toEqual({ data_collection: "deny", zdr: true });
  });

  it("niveau non accepté : un objet reasoning déjà présent reste intact", () => {
    expect(send("medium", { reasoning: { exclude: true } }).reasoning).toEqual({ exclude: true });
  });

  it("Qwen3.8 27B : medium toujours envoyé", () => {
    const body = withOnlinePolicy({ model: "qwen/qwen3.8-27b" }, { PRAXIA_ONLINE_REASONING_EFFORT: "medium" }, POLICY) as Record<string, unknown>;
    expect(body.reasoning).toEqual({ effort: "medium" });
  });
});

describe("ONLINE_MODELS", () => {
  it("Qwen4 35B A3B par défaut", () => {
    expect(DEFAULT_ONLINE_MODEL_ID).toBe("qwen/qwen4-35b-a3b");
  });

  it("n'expose plus qwen3.8-flash (aucun fournisseur zéro-rétention)", () => {
    expect(ONLINE_MODEL_IDS).not.toContain("qwen/qwen3.8-flash");
    expect(ONLINE_MODEL_IDS).toContain("qwen/qwen3.8-27b");
  });
});

describe("onlineReasoningEffort", () => {
  it("accepte les niveaux OpenRouter, ignore le reste", () => {
    expect(onlineReasoningEffort({ PRAXIA_ONLINE_REASONING_EFFORT: "low" })).toBe("low");
    expect(onlineReasoningEffort({ PRAXIA_ONLINE_REASONING_EFFORT: " Medium " })).toBe("medium");
    expect(onlineReasoningEffort({ PRAXIA_ONLINE_REASONING_EFFORT: "turbo" })).toBeUndefined();
    expect(onlineReasoningEffort({})).toBeUndefined();
  });
});

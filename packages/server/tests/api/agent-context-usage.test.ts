import { describe, it, expect } from "vitest";
import { contextTokensFromUsage, createContextUsageTracker, threadFinishReason } from "../../src/api/v1/praxia/agent/route.js";

describe("contextTokensFromUsage", () => {
  it("somme input + output", () => {
    expect(contextTokensFromUsage({ inputTokens: 1200, outputTokens: 340 })).toBe(1540);
  });

  it("tolère un champ manquant", () => {
    expect(contextTokensFromUsage({ inputTokens: 1200 })).toBe(1200);
    expect(contextTokensFromUsage({ outputTokens: 50 })).toBe(50);
    expect(contextTokensFromUsage({})).toBe(0);
  });

  it("usage absent → 0", () => {
    expect(contextTokensFromUsage(undefined)).toBe(0);
    expect(contextTokensFromUsage(null)).toBe(0);
  });
});

describe("createContextUsageTracker (B2 : jauge et compaction sur la dernière étape)", () => {
  it("tour à 3 étapes d'outils : l'occupation = dernière étape, pas la somme des étapes", () => {
    const t = createContextUsageTracker();
    t.observe({ type: "finish-step", usage: { inputTokens: 3000, outputTokens: 100 } });
    t.observe({ type: "finish-step", usage: { inputTokens: 4500, outputTokens: 120 } });
    t.observe({ type: "finish-step", usage: { inputTokens: 6000, outputTokens: 400 } });
    // totalUsage additionné par l'AI SDK = 13 500 + 620 : surestimé (plus de 2x).
    expect(t.contextTokens({ inputTokens: 13_500, outputTokens: 620 })).toBe(6400);
  });

  it("aucun finish-step vu : repli sur totalUsage", () => {
    const t = createContextUsageTracker();
    t.observe({ type: "text-delta" });
    expect(t.contextTokens({ inputTokens: 900, outputTokens: 50 })).toBe(950);
  });
});

describe("threadFinishReason : motif de fin montré dans le fil", () => {
  it("texte coupé (length) et filtre du fournisseur (content-filter) : gardés", () => {
    expect(threadFinishReason("length")).toBe("length");
    expect(threadFinishReason("content-filter")).toBe("content-filter");
  });

  it("fin normale, outils, erreur (déjà affichée par le bandeau d'erreur) ou inconnu : rien", () => {
    for (const reason of ["stop", "tool-calls", "error", "other", "unknown", undefined, 42]) {
      expect(threadFinishReason(reason)).toBeUndefined();
    }
  });
});

import { describe, expect, it } from "vitest";

import { MODEL_CATALOG } from "../src/catalog.js";
import { NoModelAvailableError, getModelBySlug, selectModel } from "../src/selector.js";
import type { HardwareInfo, SelectionContext } from "../src/types.js";

function hw(ramGb: number): HardwareInfo {
  return { ramGb, cpuArch: "test", diskFreeGb: 100 };
}

function ctx(overrides: Partial<SelectionContext>): SelectionContext {
  return {
    promptTokens: 200,
    installedModels: MODEL_CATALOG.map((m) => m.slug),
    ...overrides,
  };
}

describe("selectModel — happy path", () => {
  it("on a 8 GB machine, picks the leger model", () => {
    const r = selectModel(hw(8), ctx({}));
    expect(r.model.tier).toBe("leger");
    expect(r.model.slug).toBe("phi-4-mini");
  });

  it("on a 32 GB machine with chat task, picks the best chat model available", () => {
    const r = selectModel(hw(32), ctx({ taskHint: "chat" }));
    // Best chat-specialty = gemma4-e4b (standard tier) ; phi-4-mini sinon.
    expect(["gemma4-e4b", "phi-4-mini"]).toContain(r.model.slug);
  });

  it("on a 64 GB machine with long_doc hint, picks gemma 26b long_doc", () => {
    const r = selectModel(hw(64), ctx({ taskHint: "long_doc" }));
    expect(r.model.specialty).toBe("long_doc");
    expect(r.model.slug).toBe("gemma4-26b-a4b"); // MoE A4B : même long_doc, vitesse 4B
  });

  it("on a 128 GB machine with legal_analysis, picks the best legal model", () => {
    const r = selectModel(hw(128), ctx({ taskHint: "legal_analysis" }));
    expect(r.model.specialty).toBe("legal_analysis");
    // Étude 2026-06-10 : qwen3.5-122b (elite) dépasse gemma4-31b (pro) si installé.
    expect(["gemma4-31b", "qwen3.5-122b"]).toContain(r.model.slug);
    expect(r.model.slug).toBe("qwen3.5-122b");
  });

  it("includes the reason string with tier+model", () => {
    const r = selectModel(hw(16), ctx({}));
    expect(r.reason).toContain("tier=standard");
    expect(r.reason).toContain("model=");
  });

  it("promptTokens > 10k auto-switches to long_doc specialty", () => {
    const r = selectModel(hw(32), ctx({ promptTokens: 20_000 }));
    expect(r.model.specialty).toBe("long_doc");
  });
});

describe("selectModel — fallbacks & errors", () => {
  it("throws NoModelAvailable when machine RAM < 8 GB", () => {
    expect(() => selectModel(hw(4), ctx({}))).toThrow(NoModelAvailableError);
  });

  it("throws when no installed model fits the tier", () => {
    expect(() =>
      selectModel(hw(8), ctx({ installedModels: ["gemma4-31b"] })),
    ).toThrow(/no installed model fits/);
  });

  it("ignores embed-specialty models when selecting for chat", () => {
    const r = selectModel(
      hw(8),
      ctx({ installedModels: ["phi-4-mini", "bge-m3"] }),
    );
    expect(r.model.slug).toBe("phi-4-mini");
  });

  it("picks the highest tier model among installed when no specialty match", () => {
    const r = selectModel(
      hw(64),
      ctx({ installedModels: ["gemma4-e4b", "gemma4-26b"] }),
    );
    // gemma4-26b est "long_doc" ; le sélecteur ne préfère long_doc que sur hint
    // ou promptTokens > 10k. Sans hint et 200 tok → "chat" → gemma4-e4b.
    expect(r.model.slug).toBe("gemma4-e4b");
  });
});

describe("getModelBySlug", () => {
  it("returns the catalog entry when present", () => {
    expect(getModelBySlug("phi-4-mini")?.ollamaPullId).toBe("phi4:mini");
  });

  it("returns undefined for unknown slugs", () => {
    expect(getModelBySlug("missing")).toBeUndefined();
  });
});

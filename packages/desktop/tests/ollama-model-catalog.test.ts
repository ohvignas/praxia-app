import { describe, expect, it } from "vitest";

import {
  INSTALLABLE_PRAXIA_MODELS,
  PRAXIA_MODEL_TIERS,
  findInstallableModel,
  selectRecommendedPraxiaModel,
} from "../electron/ollama-model-catalog";

describe("ollama-model-catalog", () => {
  it("modèle par défaut aligné sur le catalogue RAG (qwen recommandé en 8/16/32 Go)", () => {
    // Étude 2026-06-14 : qwen domine le prefill (RAG permanent). Le défaut
    // auto-installé suit le « recommandé » du catalogue model-selector.
    expect(selectRecommendedPraxiaModel(gb(8)).id).toBe("qwen3.5:2b");
    expect(selectRecommendedPraxiaModel(gb(16)).id).toBe("qwen3.5:9b");
    expect(selectRecommendedPraxiaModel(gb(24)).id).toBe("qwen3.5:9b");
    expect(selectRecommendedPraxiaModel(gb(32)).id).toBe("qwen3.5:9b");
    expect(selectRecommendedPraxiaModel(gb(48)).id).toBe("gemma4:31b");
    expect(selectRecommendedPraxiaModel(gb(68)).id).toBe("gemma4:31b");
    expect(selectRecommendedPraxiaModel(gb(128)).id).toBe("gemma4:31b");
    expect(selectRecommendedPraxiaModel(gb(256)).id).toBe("gemma4:31b");
  });

  it("ne recommande que des modèles avec entrée image pour le RAG multimodal", () => {
    for (const tier of PRAXIA_MODEL_TIERS) {
      expect(tier.model.input).toContain("image");
    }
  });

  it("allowlist install-model : tags de l'étude 2026-06-10, tous multimodaux, ids uniques", () => {
    // Tags vérifiés sur ollama.com — un id hors allowlist est refusé par l'IPC.
    for (const id of [
      "gemma4:e2b",
      "gemma4:e4b",
      "gemma4:12b",
      "gemma4:26b",
      "gemma4:31b",
      "qwen3.5:2b",
      "qwen3.5:4b",
      "qwen3.5:9b",
      "qwen3.5:27b",
      "qwen3.5:35b",
      "qwen3.5:122b",
    ]) {
      expect(findInstallableModel(id)?.id, id).toBe(id);
    }
    expect(findInstallableModel("evil/model:latest")).toBeUndefined();
    for (const model of INSTALLABLE_PRAXIA_MODELS) {
      expect(model.input, model.id).toContain("image");
      expect(model.sizeBytes, model.id).toBeGreaterThan(0);
    }
    const ids = INSTALLABLE_PRAXIA_MODELS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

function gb(value: number): number {
  return value * 1024 ** 3;
}

import { describe, expect, it } from "vitest";

import {
  MODEL_CATALOG,
  approxContextPages,
  getModelBySlug,
  modelChoicesForTier,
  visibleModelCards,
} from "../src/catalog.js";
import type { Tier } from "../src/types.js";

/** RAM réelle du palier (Go) — un choix est « exécutable » si minRamGb <= cette valeur. */
const TIER_RAM_GB: Record<Tier, number> = {
  leger: 8,
  standard: 16,
  bon: 32,
  pro: 64,
  elite: 128,
};

const ALL_TIERS: Tier[] = ["leger", "standard", "bon", "pro", "elite"];

describe("MODEL_CATALOG — rétrocompat", () => {
  it("conserve les entrées known-good existantes", () => {
    expect(getModelBySlug("phi-4-mini")?.ollamaPullId).toBe("phi4:mini");
    expect(getModelBySlug("gemma4-e4b")?.ollamaPullId).toBe("gemma4:e4b");
    expect(getModelBySlug("gemma4-26b")?.ollamaPullId).toBe("gemma4:26b");
    expect(getModelBySlug("gemma4-31b")?.ollamaPullId).toBe("gemma4:31b");
    expect(getModelBySlug("bge-m3")?.ollamaPullId).toBe("bge-m3");
  });

  it("les nouvelles entrées de l'étude 2026-06-10 sont présentes et multimodales", () => {
    for (const slug of [
      "gemma4-e2b",
      "gemma4-12b",
      "qwen3.5-2b",
      "qwen3.5-4b",
      "qwen3.5-9b",
      "qwen3.5-27b",
      "qwen3.5-35b",
      "qwen3.5-122b",
    ]) {
      const model = getModelBySlug(slug);
      expect(model, slug).toBeDefined();
      expect(model?.multimodal, slug).toBe(true);
      expect(model?.speedRating, slug).toBeGreaterThanOrEqual(1);
      expect(model?.speedRating, slug).toBeLessThanOrEqual(5);
      expect(model?.reasoningRating, slug).toBeGreaterThanOrEqual(1);
      expect(model?.reasoningRating, slug).toBeLessThanOrEqual(5);
    }
  });

  it("aucun doublon de slug ni de tag Ollama", () => {
    const slugs = MODEL_CATALOG.map((m) => m.slug);
    const pullIds = MODEL_CATALOG.map((m) => m.ollamaPullId);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(new Set(pullIds).size).toBe(pullIds.length);
  });
});

describe("modelChoicesForTier — étude 2026-06-10", () => {
  it.each(ALL_TIERS)("palier %s : 3 choix TOUS exécutables (aucune carte grisée)", (tier) => {
    const choices = modelChoicesForTier(tier);
    const ramGb = TIER_RAM_GB[tier];
    for (const choice of [choices.fast, choices.balanced, choices.powerful]) {
      expect(choice.minRamGb, choice.slug).toBeLessThanOrEqual(ramGb);
      // Les avocats scannent des pièces : tous les choix lisent les images.
      expect(choice.multimodal, choice.slug).toBe(true);
      expect(choice.sizeGb, choice.slug).toBeGreaterThan(0);
    }
  });

  it.each(ALL_TIERS)("palier %s : la reco (qwen, prefill rapide RAG) présélectionnable", (tier) => {
    const choices = modelChoicesForTier(tier);
    expect(choices.recommended).toBe("balanced");
    // Étude 2026-06-14 : qwen domine le prefill (RAG permanent) → recommandé.
    expect(choices[choices.recommended].family).toBe("qwen");
  });

  it("les 3 choix d'un palier sont distincts", () => {
    // Le palier « leger » dédoublonne fast===balanced (qwen2b) côté UI ; ici on
    // vérifie la distinction des slots là où elle existe (standard → elite).
    for (const tier of ["standard", "bon", "pro", "elite"] as Tier[]) {
      const { fast, balanced, powerful } = modelChoicesForTier(tier);
      expect(new Set([fast.slug, balanced.slug, powerful.slug]).size).toBe(3);
    }
  });

  it("palier leger : fast === balanced (qwen2b, dédup UI) ; powerful distinct", () => {
    const { fast, balanced, powerful } = modelChoicesForTier("leger");
    expect(fast.slug).toBe(balanced.slug);
    expect(fast.ollamaPullId).toBe("qwen3.5:2b");
    expect(powerful.ollamaPullId).toBe("qwen3.5:4b");
  });

  it("mapping exact des recos par palier (qwen recommandé, gemma en intelligence)", () => {
    // balanced = recommandé = qwen (prefill rapide, dominant en RAG permanent).
    expect(modelChoicesForTier("leger").balanced.ollamaPullId).toBe("qwen3.5:2b");
    expect(modelChoicesForTier("standard").balanced.ollamaPullId).toBe("qwen3.5:9b");
    expect(modelChoicesForTier("bon").balanced.ollamaPullId).toBe("qwen3.5:9b");
    expect(modelChoicesForTier("pro").balanced.ollamaPullId).toBe("qwen3.5:27b");
    expect(modelChoicesForTier("elite").balanced.ollamaPullId).toBe("qwen3.5:27b");
    // powerful = gemma là où la RAM suit (option « intelligence », plus lente en RAG).
    expect(modelChoicesForTier("standard").powerful.ollamaPullId).toBe("gemma4:12b");
    expect(modelChoicesForTier("bon").powerful.ollamaPullId).toBe("gemma4:26b");
    expect(modelChoicesForTier("pro").powerful.ollamaPullId).toBe("gemma4:31b");
    expect(modelChoicesForTier("elite").powerful.ollamaPullId).toBe("qwen3.5:122b");
  });
});

describe("visibleModelCards — dédup par slug", () => {
  it("palier leger : 2 cartes (qwen2b reco + qwen4b), pas de doublon qwen2b", () => {
    const cards = visibleModelCards(modelChoicesForTier("leger"));
    expect(cards).toHaveLength(2);
    expect(cards.map((c) => c.model.ollamaPullId)).toEqual(["qwen3.5:2b", "qwen3.5:4b"]);
    // Le slot recommandé (balanced) l'emporte sur la carte dédoublonnée → garde le badge.
    expect(cards[0]?.kind).toBe("balanced");
    expect(cards[1]?.kind).toBe("powerful");
  });

  it.each(["standard", "bon", "pro", "elite"] as Tier[])(
    "palier %s : 3 cartes distinctes conservées dans l'ordre",
    (tier) => {
      const cards = visibleModelCards(modelChoicesForTier(tier));
      expect(cards).toHaveLength(3);
      expect(cards.map((c) => c.kind)).toEqual(["fast", "balanced", "powerful"]);
    },
  );
});

describe("approxContextPages", () => {
  it("128K ≈ 200 pages, 256K ≈ 400 pages", () => {
    expect(approxContextPages(128_000)).toBe(200);
    expect(approxContextPages(256_000)).toBe(400);
  });
});

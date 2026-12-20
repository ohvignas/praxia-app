// Catalogue Praxia — modèles LLM locaux supportés via Ollama.
// Aligné §8.2 et §8.3 du design doc + étude 2026-06-10
// (docs/superpowers/specs/2026-06-10-model-catalog-study.md) : chaque tag a été
// vérifié sur ollama.com/library/<model> — un tag non vérifié n'entre pas ici.
import type { LocalModel, Tier, TierModelChoices } from "./types.js";

export const MODEL_CATALOG: readonly LocalModel[] = [
  {
    slug: "phi-4-mini",
    ollamaPullId: "phi4:mini",
    displayName: "Phi-4 Mini",
    family: "phi",
    minRamGb: 8,
    tier: "leger",
    sizeGb: 3.5,
    contextWindow: 16_000,
    specialty: "chat",
    multimodal: false,
    speedRating: 5,
    reasoningRating: 2,
  },
  {
    slug: "gemma4-e4b",
    ollamaPullId: "gemma4:e4b",
    displayName: "Gemma 4 E4B",
    family: "gemma",
    minRamGb: 16,
    tier: "standard",
    sizeGb: 9.6,
    contextWindow: 128_000,
    specialty: "chat",
    multimodal: true,
    speedRating: 3,
    reasoningRating: 4,
  },
  {
    slug: "gemma4-26b-a4b",
    ollamaPullId: "gemma4:26b-a4b-it-qat",
    displayName: "Gemma 4 26B A4B (MoE rapide)",
    family: "gemma",
    minRamGb: 32,
    tier: "bon",
    sizeGb: 16,
    contextWindow: 256_000,
    specialty: "long_doc",
    multimodal: true,
    speedRating: 4,
    reasoningRating: 4,
  },
  {
    slug: "gemma4-26b",
    ollamaPullId: "gemma4:26b",
    displayName: "Gemma 4 26B (MoE)",
    family: "gemma",
    minRamGb: 32,
    tier: "bon",
    sizeGb: 18,
    contextWindow: 256_000,
    specialty: "long_doc",
    multimodal: true,
    speedRating: 4,
    reasoningRating: 4,
  },
  {
    slug: "gemma4-31b",
    ollamaPullId: "gemma4:31b",
    displayName: "Gemma 4 31B Dense",
    family: "gemma",
    minRamGb: 48,
    tier: "pro",
    sizeGb: 20,
    contextWindow: 256_000,
    specialty: "legal_analysis",
    multimodal: true,
    speedRating: 2,
    reasoningRating: 5,
  },
  {
    slug: "bge-m3",
    ollamaPullId: "bge-m3",
    displayName: "BGE-M3 (embeddings multilingues)",
    family: "llama",
    minRamGb: 8,
    tier: "leger",
    sizeGb: 1.2,
    contextWindow: 8_192,
    specialty: "embed",
  },
  // --- Entrées issues de l'étude 2026-06-10 (tags vérifiés sur ollama.com) ---
  {
    slug: "gemma4-e2b",
    ollamaPullId: "gemma4:e2b",
    displayName: "Gemma 4 E2B",
    family: "gemma",
    minRamGb: 8,
    tier: "leger",
    sizeGb: 7.2,
    contextWindow: 128_000,
    specialty: "chat",
    multimodal: true,
    speedRating: 4,
    reasoningRating: 3,
  },
  {
    slug: "gemma4-12b",
    ollamaPullId: "gemma4:12b",
    displayName: "Gemma 4 12B",
    family: "gemma",
    minRamGb: 16,
    tier: "standard",
    sizeGb: 7.6,
    contextWindow: 256_000,
    specialty: "long_doc",
    multimodal: true,
    speedRating: 4,
    reasoningRating: 4,
  },
  {
    slug: "qwen3.5-2b",
    ollamaPullId: "qwen3.5:2b",
    displayName: "Qwen 3.5 2B",
    family: "qwen",
    minRamGb: 8,
    tier: "leger",
    sizeGb: 2.7,
    contextWindow: 256_000,
    specialty: "chat",
    multimodal: true,
    speedRating: 5,
    reasoningRating: 2,
  },
  {
    slug: "qwen3.5-4b",
    ollamaPullId: "qwen3.5:4b",
    displayName: "Qwen 3.5 4B",
    family: "qwen",
    minRamGb: 8,
    tier: "leger",
    sizeGb: 3.4,
    contextWindow: 256_000,
    specialty: "chat",
    multimodal: true,
    speedRating: 5,
    reasoningRating: 3,
  },
  {
    slug: "qwen3.5-9b",
    ollamaPullId: "qwen3.5:9b",
    displayName: "Qwen 3.5 9B",
    family: "qwen",
    minRamGb: 8,
    tier: "leger",
    sizeGb: 6.6,
    contextWindow: 256_000,
    specialty: "chat",
    multimodal: true,
    speedRating: 3,
    reasoningRating: 4,
  },
  {
    slug: "qwen3.5-27b",
    ollamaPullId: "qwen3.5:27b",
    displayName: "Qwen 3.5 27B",
    family: "qwen",
    minRamGb: 32,
    tier: "bon",
    sizeGb: 17,
    contextWindow: 256_000,
    specialty: "long_doc",
    multimodal: true,
    speedRating: 2,
    reasoningRating: 5,
  },
  {
    slug: "qwen3.5-35b",
    ollamaPullId: "qwen3.5:35b",
    displayName: "Qwen 3.5 35B (MoE)",
    family: "qwen",
    minRamGb: 48,
    tier: "pro",
    sizeGb: 24,
    contextWindow: 256_000,
    specialty: "legal_analysis",
    multimodal: true,
    speedRating: 3,
    reasoningRating: 5,
  },
  {
    slug: "qwen3.5-122b",
    ollamaPullId: "qwen3.5:122b",
    displayName: "Qwen 3.5 122B (MoE)",
    family: "qwen",
    minRamGb: 96,
    tier: "elite",
    sizeGb: 81,
    contextWindow: 256_000,
    specialty: "legal_analysis",
    multimodal: true,
    speedRating: 2,
    reasoningRating: 5,
  },
];

export function getModelBySlug(slug: string): LocalModel | undefined {
  return MODEL_CATALOG.find((m) => m.slug === slug);
}

/** Vulgarisation « mémoire de travail » : 128K ≈ 200 pages, 256K ≈ 400 pages. */
export function approxContextPages(contextWindow: number): number {
  return Math.round(contextWindow / 640);
}

function mustGet(slug: string): LocalModel {
  const model = getModelBySlug(slug);
  if (!model) throw new Error(`[model-selector] catalog entry missing: ${slug}`);
  return model;
}

// Étude perf RAG mesurée 2026-06-14 : Praxia est une app RAG permanente, où le
// PREFILL domine (les docs changent à chaque requête). Mesures réelles :
// qwen3.5:4b prefill 93 tok/s vs gemma4:e2b 33 tok/s (3× plus lent) → qwen est le
// meilleur choix pour le RAG. Le tool-calling s'effondre sous 4B (qwen2b 43 % BFCL,
// qwen4b 50 %) : rien sous qwen2b n'est viable pour la boucle agent.
// Reco = qwen (toujours « balanced », prefill rapide) ; gemma proposé en
// « powerful » (option intelligence) là où la RAM suit, même s'il est plus lent
// en recherche. Tous les choix RENTRENT dans la RAM du palier (aucune carte grisée).
const TIER_CHOICES: Record<Tier, { fast: string; balanced: string; powerful: string }> = {
  // 8 Go : rien sous qwen2b ne tient les outils ; fast===balanced (dédup UI).
  leger: { fast: "qwen3.5-2b", balanced: "qwen3.5-2b", powerful: "qwen3.5-4b" },
  standard: { fast: "qwen3.5-4b", balanced: "qwen3.5-9b", powerful: "gemma4-12b" },
  bon: { fast: "qwen3.5-4b", balanced: "qwen3.5-9b", powerful: "gemma4-26b" },
  pro: { fast: "gemma4-26b", balanced: "qwen3.5-27b", powerful: "gemma4-31b" },
  elite: { fast: "gemma4-31b", balanced: "qwen3.5-27b", powerful: "qwen3.5-122b" },
};

/** Les 3 cartes Rapide / Équilibré / Puissant du palier — toutes exécutables. */
export function modelChoicesForTier(tier: Tier): TierModelChoices {
  const slugs = TIER_CHOICES[tier];
  return {
    fast: mustGet(slugs.fast),
    balanced: mustGet(slugs.balanced),
    powerful: mustGet(slugs.powerful),
    recommended: "balanced",
  };
}

/** Une carte affichable : son slot logique + le modèle. */
export interface ModelCard {
  kind: "fast" | "balanced" | "powerful";
  model: LocalModel;
}

/**
 * Cartes à AFFICHER pour un palier, dédoublonnées par slug : quand deux slots
 * pointent le même modèle (ex. 8 Go où fast===balanced=qwen2b), on n'affiche
 * qu'UNE carte. Le slot recommandé l'emporte (il garde le badge « Recommandé »).
 * Ordre conservé : Rapide, Équilibré, Puissant.
 */
export function visibleModelCards(choices: TierModelChoices): ModelCard[] {
  const order: ("fast" | "balanced" | "powerful")[] = ["fast", "balanced", "powerful"];
  const bySlug = new Map<string, ModelCard>();
  for (const kind of order) {
    const model = choices[kind];
    const existing = bySlug.get(model.slug);
    // Premier vu, OU on remplace par le slot recommandé pour garder le badge.
    if (!existing || kind === choices.recommended) bySlug.set(model.slug, { kind, model });
  }
  // Ré-ordonne selon l'ordre Rapide/Équilibré/Puissant du slot retenu.
  return [...bySlug.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

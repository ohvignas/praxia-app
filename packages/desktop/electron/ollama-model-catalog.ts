export interface PraxiaModelSpec {
  id: string;
  name: string;
  sizeLabel: string;
  sizeBytes: number;
  description: string;
  input: readonly ("text" | "image" | "audio")[];
}

export interface PraxiaModelTier {
  minRamGb: number;
  model: PraxiaModelSpec;
}

import { formatBytes } from "./format-units";

const GIB = 1024 ** 3;

// Défaut auto-installé aligné sur le « recommandé » du catalogue model-selector.
// Étude perf RAG mesurée 2026-06-14 : Praxia est une app RAG permanente où le
// PREFILL domine. qwen3.5:4b prefill 93 tok/s vs gemma4:e2b 33 tok/s (3× plus
// lent) → qwen est le meilleur défaut pour le RAG. Le tool-calling s'effondre
// sous 4B (qwen2b 43 % BFCL, qwen4b 50 %) : rien sous qwen2b pour l'agent.
// Tiers calés sur la RAM RÉELLE (os.totalmem), modèle qui tient EN MARGE :
// 8 Go→qwen2b, 16 Go→qwen4b, 32 Go→qwen9b, 48 Go+→gemma4:31b (qualité max).
// Tags Ollama réels : qwen3.5:2b (2,7 Go), 4b (3,4 Go), 9b (6,6 Go), gemma4:31b (20 Go).
export const PRAXIA_MODEL_TIERS: readonly PraxiaModelTier[] = [
  {
    minRamGb: 8,
    model: {
      id: "qwen3.5:2b",
      name: "Qwen 3.5 2B",
      sizeLabel: formatBytes(2.7 * GIB),
      sizeBytes: 2.7 * GIB,
      description: "Multimodal léger, prefill rapide (recherche), 256K contexte. Mac de 8 à 15 Go.",
      input: ["text", "image"],
    },
  },
  {
    minRamGb: 16,
    model: {
      id: "qwen3.5:9b",
      name: "Qwen 3.5 9B",
      sizeLabel: formatBytes(6.6 * GIB),
      sizeBytes: 6.6 * GIB,
      description: "Multimodal 9B, raisonnement + outils, 256K contexte. Exigeant en mémoire sur 16 Go (peut ralentir si d'autres apps sont ouvertes).",
      input: ["text", "image"],
    },
  },
  {
    minRamGb: 32,
    model: {
      id: "qwen3.5:9b",
      name: "Qwen 3.5 9B",
      sizeLabel: formatBytes(6.6 * GIB),
      sizeBytes: 6.6 * GIB,
      description: "Multimodal dense 9B, prefill rapide (recherche), 256K contexte. Mac de 32 à 47 Go.",
      input: ["text", "image"],
    },
  },
  {
    minRamGb: 48,
    model: {
      id: "gemma4:31b",
      name: "Gemma 4 31B Dense",
      sizeLabel: formatBytes(20 * GIB),
      sizeBytes: 20 * GIB,
      description: "Qualité maximale, multimodal, 256K contexte. Mac 48 Go et plus.",
      input: ["text", "image"],
    },
  },
];

const DEFAULT_FALLBACK_MODEL = PRAXIA_MODEL_TIERS[0]?.model ?? {
  id: "qwen3.5:2b",
  name: "Qwen 3.5 2B",
  sizeLabel: formatBytes(2.7 * GIB),
  sizeBytes: 2.7 * GIB,
  description: "Multimodal léger, prefill rapide (recherche), 256K contexte. Mac de 8 à 15 Go.",
  input: ["text", "image"],
};

export const DEFAULT_PRAXIA_MODEL = selectRecommendedPraxiaModel(16 * GIB);

export function selectRecommendedPraxiaModel(totalMemoryBytes: number): PraxiaModelSpec {
  const ramGb = totalMemoryBytes / GIB;
  let selected = DEFAULT_FALLBACK_MODEL;
  for (const tier of PRAXIA_MODEL_TIERS) {
    if (ramGb >= tier.minRamGb) selected = tier.model;
  }
  return selected;
}

export function requiredFreeBytesForModel(model: PraxiaModelSpec): number {
  return model.sizeBytes + Math.max(2 * GIB, model.sizeBytes * 0.15);
}

// Modèles installables à la demande depuis l'onboarding (étude 2026-06-10,
// docs/superpowers/specs/2026-06-10-model-catalog-study.md). Sert d'allowlist
// pour l'IPC `praxia:install-model` : tout id hors de cette liste est refusé.
// Tags vérifiés sur ollama.com (gemma4 + qwen3.5, multimodaux + tool use).
const INSTALLABLE_WITH_DUPES: readonly PraxiaModelSpec[] = [
  // Défauts par palier (qwen 2b/9b + gemma4:31b) — définis dans PRAXIA_MODEL_TIERS.
  ...PRAXIA_MODEL_TIERS.map((tier) => tier.model),
  // qwen3.5:4b — carte « Rapide » du palier 16 Go (le défaut 16 Go est le 9b) :
  // prefill rapide, idéal RAG, hors paliers depuis que le 9b est recommandé.
  {
    id: "qwen3.5:4b",
    name: "Qwen 3.5 4B",
    sizeLabel: formatBytes(3.4 * GIB),
    sizeBytes: 3.4 * GIB,
    description: "Multimodal, prefill rapide (recherche) + outils fiables, 256K contexte.",
    input: ["text", "image"],
  },
  // Alternatives gemma (option « intelligence » plus lente en RAG) hors paliers.
  {
    id: "gemma4:e2b",
    name: "Gemma 4 E2B",
    sizeLabel: formatBytes(7.2 * GIB),
    sizeBytes: 7.2 * GIB,
    description: "Multimodal (texte+image), 128K contexte. Plus poussé que qwen2b, mais plus lent en recherche.",
    input: ["text", "image"],
  },
  {
    id: "gemma4:e4b",
    name: "Gemma 4 E4B",
    sizeLabel: formatBytes(9.6 * GIB),
    sizeBytes: 9.6 * GIB,
    description: "Multimodal (texte+image), 128K contexte. Plus poussé, mais plus lent en recherche.",
    input: ["text", "image"],
  },
  {
    id: "gemma4:12b",
    name: "Gemma 4 12B",
    sizeLabel: formatBytes(7.6 * GIB),
    sizeBytes: 7.6 * GIB,
    description: "Multimodal dense, 256K contexte. Plus poussé, mais plus lent en recherche.",
    input: ["text", "image"],
  },
  {
    id: "gemma4:26b",
    name: "Gemma 4 26B (MoE)",
    sizeLabel: formatBytes(18 * GIB),
    sizeBytes: 18 * GIB,
    description: "Multimodal, ~3,8B actifs, 256K contexte. Plus poussé, mais plus lent en recherche.",
    input: ["text", "image"],
  },
  {
    id: "qwen3.5:27b",
    name: "Qwen 3.5 27B",
    sizeLabel: formatBytes(17 * GIB),
    sizeBytes: 17 * GIB,
    description: "Multimodal dense 27B, raisonnement profond, 256K contexte.",
    input: ["text", "image"],
  },
  {
    id: "qwen3.5:35b",
    name: "Qwen 3.5 35B (MoE)",
    sizeLabel: formatBytes(24 * GIB),
    sizeBytes: 24 * GIB,
    description: "Multimodal MoE, raisonnement profond, 256K contexte.",
    input: ["text", "image"],
  },
  {
    id: "qwen3.5:122b",
    name: "Qwen 3.5 122B (MoE)",
    sizeLabel: formatBytes(81 * GIB),
    sizeBytes: 81 * GIB,
    description: "Multimodal MoE très large, 256K contexte. Mac 96 Go et plus.",
    input: ["text", "image"],
  },
];

// Dédup par id : un même modèle peut être le défaut de deux paliers (ex.
// qwen3.5:9b sur 16 ET 32 Go) — l'allowlist ne doit lister chaque id qu'une fois.
export const INSTALLABLE_PRAXIA_MODELS: readonly PraxiaModelSpec[] =
  INSTALLABLE_WITH_DUPES.filter(
    (model, index, all) => all.findIndex((m) => m.id === model.id) === index,
  );

export function findInstallableModel(id: string): PraxiaModelSpec | undefined {
  return INSTALLABLE_PRAXIA_MODELS.find((model) => model.id === id);
}

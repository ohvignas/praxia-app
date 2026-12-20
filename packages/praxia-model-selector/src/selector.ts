// Sélecteur de modèle local — heuristique :
//   1. Filtrer le catalogue par tier accessible (RAM) + modèles installés
//   2. Si taskHint == "long_doc" ou promptTokens > 10k → préférer specialty "long_doc"
//   3. Si taskHint == "legal_analysis" → préférer "legal_analysis"
//   4. Sinon → prendre le plus puissant "chat" disponible
//
// Renvoie aussi une `reason` lisible (à loguer dans audit_log).
import { MODEL_CATALOG, getModelBySlug } from "./catalog.js";
import type { HardwareInfo, LocalModel, SelectionContext, SelectionResult, Tier } from "./types.js";
import { resolveTier } from "./tier-resolver.js";

const TIER_RANK: Record<Tier, number> = {
  leger: 1,
  standard: 2,
  bon: 3,
  pro: 4,
  elite: 5,
};

export class NoModelAvailableError extends Error {
  constructor(reason: string) {
    super(`[model-selector] no model available: ${reason}`);
    this.name = "NoModelAvailableError";
  }
}

/**
 * Choisit un modèle parmi `installedModels`, en respectant le tier max
 * de la machine et le hint de tâche.
 */
export function selectModel(hardware: HardwareInfo, context: SelectionContext): SelectionResult {
  const machineTier = resolveTier(hardware);
  if (machineTier === null) {
    throw new NoModelAvailableError("machine does not meet minimum 8 GB RAM");
  }

  const machineRank = TIER_RANK[machineTier];

  // 1. Filtrer : installé + tier accessible
  const installedSet = new Set(context.installedModels);
  const candidates = MODEL_CATALOG.filter(
    (m) => installedSet.has(m.slug) && TIER_RANK[m.tier] <= machineRank && m.specialty !== "embed",
  );
  if (candidates.length === 0) {
    throw new NoModelAvailableError(
      `no installed model fits the machine tier (${machineTier}); installed=[${context.installedModels.join(",")}]`,
    );
  }

  // 2. Déterminer la specialty préférée
  const longDocNeeded = context.taskHint === "long_doc" || context.promptTokens > 10_000;
  const legalNeeded = context.taskHint === "legal_analysis";

  let preferred: LocalModel | undefined;
  if (legalNeeded) {
    preferred = pickBestBySpecialty(candidates, "legal_analysis");
  } else if (longDocNeeded) {
    preferred = pickBestBySpecialty(candidates, "long_doc");
  }
  if (!preferred) {
    preferred = pickBestBySpecialty(candidates, "chat");
  }
  if (!preferred) {
    // Fallback ultime : n'importe quel modèle non-embed installé
    preferred = candidates.reduce((best, cur) =>
      TIER_RANK[cur.tier] > TIER_RANK[best.tier] ? cur : best,
    );
  }

  const reason = buildReason(preferred, context, machineTier);
  return { model: preferred, reason };
}

function pickBestBySpecialty(
  candidates: readonly LocalModel[],
  specialty: LocalModel["specialty"],
): LocalModel | undefined {
  const match = candidates.filter((m) => m.specialty === specialty);
  if (match.length === 0) return undefined;
  return match.reduce((best, cur) => (TIER_RANK[cur.tier] > TIER_RANK[best.tier] ? cur : best));
}

function buildReason(model: LocalModel, context: SelectionContext, machineTier: Tier): string {
  const parts: string[] = [`tier=${machineTier}`, `model=${model.slug}`];
  if (context.taskHint) parts.push(`hint=${context.taskHint}`);
  if (context.promptTokens > 10_000) parts.push(`prompt=${context.promptTokens}tok`);
  if (context.sensitivity) parts.push(`sens=${context.sensitivity}`);
  return parts.join(" ");
}

export { getModelBySlug };

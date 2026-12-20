import type { ScoreDto } from "@/lib/api/score";

/** Vrai dès qu'un signal de conformité a réellement été mesuré (valeur > 0). */
export function isComplianceEvaluated(dto: ScoreDto): boolean {
  return Object.values(dto.breakdown).some((value) => value > 0);
}

/** Couleur du score ; à n'utiliser que lorsque la conformité est évaluée. */
export function complianceAccent(score: number): "success" | "warning" | "destructive" {
  if (score >= 80) return "success";
  if (score >= 50) return "warning";
  return "destructive";
}

/**
 * Ce que mesure le score affiché, d'après le calcul serveur (`compliance-score.ts`) : seule la couverture
 * des juridictions existe. Tout autre signal : rien à dire (jamais d'explication inventée).
 */
export function complianceExplanation(dto: ScoreDto): string | null {
  const keys = Object.keys(dto.breakdown);
  if (keys.length === 1 && keys[0] === "jurisdiction_coverage") {
    return "Part des affaires dont la juridiction est renseignée (en %)";
  }
  return null;
}

// Mapping RAM → tier (§8.2 design doc).
import type { HardwareInfo, Tier } from "./types.js";

const TIER_RAM_THRESHOLDS: { tier: Tier; minRamGb: number }[] = [
  { tier: "elite", minRamGb: 128 },
  { tier: "pro", minRamGb: 64 },
  { tier: "bon", minRamGb: 32 },
  { tier: "standard", minRamGb: 16 },
  { tier: "leger", minRamGb: 8 },
];

/**
 * Renvoie le tier maximal supporté par la machine.
 * `null` si même le tier "leger" (8 Go) ne peut pas tourner.
 */
export function resolveTier(hw: HardwareInfo): Tier | null {
  return resolveTierFromRamGb(hw.ramGb);
}

/** Variante directe quand seule la RAM est connue (ex. bridge renderer). */
export function resolveTierFromRamGb(ramGb: number): Tier | null {
  for (const t of TIER_RAM_THRESHOLDS) {
    if (ramGb >= t.minRamGb) return t.tier;
  }
  return null;
}

/** Pratique : nom humain du tier pour l'UI. */
export function tierDisplayName(tier: Tier): string {
  switch (tier) {
    case "leger":
      return "Léger (8 Go RAM)";
    case "standard":
      return "Standard (16 Go RAM)";
    case "bon":
      return "Bon (32 Go RAM)";
    case "pro":
      return "Pro (64 Go RAM)";
    case "elite":
      return "Élite (128 Go RAM)";
  }
}

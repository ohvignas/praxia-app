// performance-advisor.ts
// Décide le contexte Ollama (table par RAM) et l'état de santé mémoire à partir
// d'un instantané RAM/swap et du modèle chargé. PUR (aucun effet de bord).
// Calibration 2026-06-13 : le KV cache est négligeable (25,5 Mo/1000 tok) → le
// contexte se choisit par TABLE de RAM, pas par budget-KV. Le vrai levier RAM est
// le modèle + fermer des apps (cf. conseils).
import { formatBytes } from "./format-units";

const GIB = 1024 ** 3;

export interface MemorySnapshot {
  totalBytes: number;
  freeBytes: number;
  swapUsedBytes: number;
  swapTotalBytes: number;
  /**
   * Verdict de pression mémoire de macOS (`kern.memorystatus_vm_pressure_level`) :
   * 1=normal, 2=warning, 4=critical. AUTORITATIF quand présent — sur macOS la RAM
   * « libre » est ~0 en permanence (cache) et le swap est collant, donc free/swap
   * sont de faux signaux ; l'OS, lui, sait s'il thrash MAINTENANT. Absent hors macOS.
   */
  pressureLevel?: number;
}
export interface ModelFootprint {
  id: string;
  weightBytes: number;
}
export type HealthLevel = "optimal" | "tendu" | "bride";
export interface PerformanceState {
  level: HealthLevel;
  contextLength: number;
  reason: string;
  advices: string[];
  otherAppsBytes: number;
}

/**
 * Contexte par palier de RAM totale. Calibration 2026-06-13 : le KV est petit
 * (25,5 Mo/1000 tok) → on peut être généreux sans swap. Le vrai coût d'un grand
 * contexte est le PREFILL quand il se remplit (~67 tok/s) — d'où des paliers
 * « max utile » par config, jamais le max théorique du modèle (256k = ~6,5 Go KV
 * + ~1 h de prefill = inutilisable). La jauge de remplissage gère le reste.
 */
export function pickContextLength(snapshot: MemorySnapshot): number {
  const totalGiB = snapshot.totalBytes / GIB;
  if (totalGiB < 12) return 8192;    // ~8 Go
  if (totalGiB < 24) return 16384;   // ~16 Go
  if (totalGiB < 40) return 32768;   // ~32 Go
  return 65536;                      // 48 Go et plus
}

/** Plancher utile du contexte (en dessous, le modèle perd le fil de la conversation). */
export const CONTEXT_FLOOR = 4096;
/**
 * Plafond ABSOLU sélectionnable (mode « débloqué »). Ollama ramène de toute façon
 * au max réel du modèle ; on borne ici pour éviter une saisie absurde. À ce niveau
 * le prefill est très lent (cf. calibration) — réservé au déblocage explicite.
 */
export const CONTEXT_ABSOLUTE_MAX = 262144;

/**
 * Plafond « sûr » du curseur de contexte : un cran AU-DESSUS de `pickContextLength`
 * (marge confortable sans swap ni prefill rédhibitoire). Le curseur s'arrête là par
 * défaut ; aller au-delà (jusqu'à `CONTEXT_ABSOLUTE_MAX`) exige un déblocage explicite
 * « déconseillé ». PUR.
 */
export function maxSafeContextLength(snapshot: MemorySnapshot): number {
  const totalGiB = snapshot.totalBytes / GIB;
  if (totalGiB < 12) return 16384;
  if (totalGiB < 24) return 32768;
  if (totalGiB < 40) return 65536;
  return 131072;
}

/** Borne une valeur de contexte dans `[floor, max]` et la rend entière. PUR. */
export function clampContextLength(value: number, floor: number, max: number): number {
  if (!Number.isFinite(value)) return floor;
  return Math.round(Math.min(max, Math.max(floor, value)));
}

export function assessHealth(snapshot: MemorySnapshot, model: ModelFootprint): PerformanceState {
  const freeRatio = snapshot.totalBytes > 0 ? snapshot.freeBytes / snapshot.totalBytes : 1;
  const swapUsed = snapshot.swapUsedBytes;
  const otherAppsBytes = Math.max(0, snapshot.totalBytes - snapshot.freeBytes - model.weightBytes);
  const contextLength = pickContextLength(snapshot);

  let level: HealthLevel;
  if (snapshot.pressureLevel !== undefined) {
    // macOS : on suit le verdict de l'OS (1/2/4). Les seuils free/swap ci-dessous
    // donnent un « bridé » permanent à tort sur macOS (free≈0, swap collant).
    level = snapshot.pressureLevel >= 4 ? "bride" : snapshot.pressureLevel >= 2 ? "tendu" : "optimal";
  } else {
    // Linux/Windows : `free` est significatif → heuristique RAM libre + swap.
    if (swapUsed >= 3 * GIB || freeRatio < 0.1) level = "bride";
    else if (swapUsed >= 1 * GIB || freeRatio < 0.2) level = "tendu";
    else level = "optimal";
  }

  const advices: string[] = [];
  let reason: string;
  if (level === "optimal") {
    reason = "Votre configuration tourne à pleine vitesse.";
  } else {
    reason = level === "bride" ? "Mémoire saturée : les réponses sont ralenties." : "Mémoire sous tension : marge faible.";
    advices.push(`Fermez quelques applications (≈ ${formatBytes(otherAppsBytes)} utilisés par d'autres apps).`);
    advices.push("Passez en mode « Concis » pour des réponses plus rapides.");
    if (level === "bride") advices.push("Choisissez un modèle plus léger (Réglages › Modèle) pour soulager la mémoire.");
  }
  return { level, contextLength, reason, advices, otherAppsBytes };
}

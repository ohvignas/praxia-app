/**
 * Formats d'affichage partagés par le processus principal et les écrans (le rendu importe ce fichier) : une seule
 * façon d'écrire une taille ou un pourcentage dans Praxia. Virgule décimale, espace insécable avant l'unité
 * (« 1,8 Go », « 42 % »). Aucun import : le fichier doit rester utilisable des deux côtés.
 */

/** Espace insécable : l'unité ne passe jamais seule à la ligne. */
const NBSP = " ";

const UNITS = ["o", "Ko", "Mo", "Go", "To"] as const;

/** Nombre à `digits` décimales au plus, virgule décimale, sans zéro final inutile (« 10 », « 1,5 »). */
function decimal(value: number, digits: number): string {
  const fixed = value.toFixed(digits);
  const trimmed = digits > 0 ? fixed.replace(/\.?0+$/, "") : fixed;
  return trimmed.replace(".", ",");
}

/**
 * Octets → « 512 o », « 1,5 Ko », « 1,2 Mo », « 1,8 Go » (base 1024, une décimale au plus).
 * `round` : « up » pour un espace requis, « down » pour un espace libre (jamais « 12 Go requis, 12 Go libres »).
 */
export function formatBytes(bytes: number, options: { round?: "nearest" | "up" | "down" } = {}): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return `0${NBSP}o`;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const scale = unit === 0 ? 1 : 10;
  const round = options.round === "up" ? Math.ceil : options.round === "down" ? Math.floor : Math.round;
  // Écart de calcul flottant (12 Go tout rond lu 12,0000001) : il ne fait jamais monter d'un dixième.
  let rounded = round(Number((value * scale).toFixed(6))) / scale;
  // Un arrondi à 1024 passe à l'unité suivante (« 1 Go », pas « 1024 Mo »).
  if (unit < UNITS.length - 1 && rounded >= 1024) {
    rounded /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? String(rounded) : decimal(rounded, 1)}${NBSP}${UNITS[unit]}`;
}

/** Pourcentage → « 42 % », borné à [0, `max`] (100 par défaut ; un zoom passe `Infinity`) ; `digits` décimales au plus. */
export function formatPercent(value: number, digits = 0, max = 100): string {
  const bounded = Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : 0;
  return `${decimal(bounded, digits)}${NBSP}%`;
}

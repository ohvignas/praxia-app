/**
 * Paliers « ronds » du curseur de contexte (Réglages › Modèle IA). On ne propose
 * pas une valeur libre mais des crans (4k, 8k, …) bornés par le plafond fourni par
 * le main (`maxSafe` par défaut, `absoluteMax` une fois débloqué). PUR (testable).
 */
const NICE_STOPS = [4096, 8192, 16384, 32768, 65536, 131072, 262144];

/** Crans disponibles dans `[floor, max]` (toujours au moins un). */
export function contextLengthStops(floor: number, max: number): number[] {
  const stops = NICE_STOPS.filter((s) => s >= floor && s <= max);
  if (stops.length === 0) return [Math.max(floor, Math.min(max, floor))];
  // Garantit que le plafond exact figure même s'il n'est pas une puissance ronde.
  if (max > stops[stops.length - 1]!) stops.push(max);
  return stops;
}

/** Cran le plus proche d'une valeur (snap du curseur). */
export function nearestStop(value: number, stops: number[]): number {
  return stops.reduce((best, s) => (Math.abs(s - value) < Math.abs(best - value) ? s : best), stops[0]!);
}

/**
 * SEUL formatage des tokens et du contexte (jauge, en-têtes, curseur), base 1024 partout :
 * 8192→« 8k », 65536→« 64k » (jamais « 66k »), 1536→« 1.5k », 512→« 512 ».
 */
export function formatCtxK(n: number): string {
  if (n < 1024) return String(Math.round(n));
  const k = Math.round((n / 1024) * 10) / 10;
  return k < 10 && !Number.isInteger(k) ? `${k.toFixed(1)}k` : `${Math.round(n / 1024)}k`;
}

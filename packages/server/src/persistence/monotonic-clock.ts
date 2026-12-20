/**
 * Horodatages ISO strictement croissants dans ce processus : max(now(), dernier émis + 1 ms).
 * Deux créations dans la même milliseconde reçoivent donc des valeurs distinctes et ordonnées, et un tri
 * `created_at DESC` reste déterministe.
 *
 * Limites :
 * - Par processus seulement : deux processus qui écrivent la même base ne sont pas couverts.
 * - Avance en rafale : N créations dans la même ms donnent +N ms d'avance sur l'heure réelle. Elle est
 *   bornée en pratique par le débit d'écriture et se résorbe dès que l'heure réelle rattrape.
 * - Redémarrage : l'horloge repart de l'heure système ; une inversion d'ordre n'est possible que si
 *   l'avance accumulée dépasse le temps de redémarrage.
 * - Un `now()` invalide (non-nombre, NaN, ±Infinity, hors de la plage d'une Date) lève une erreur et
 *   ne touche pas le dernier instant émis : mieux vaut un échec visible qu'une date fausse en base.
 */
export interface MonotonicClock {
  nextIso(now?: () => number): string;
  /** Oublie le dernier instant émis (isolation des tests). */
  reset(): void;
}

/** Plage d'une Date ECMAScript (± 8,64 × 10¹⁵ ms). */
const MAX_DATE_MS = 8.64e15;

export function createMonotonicClock(): MonotonicClock {
  let last = Number.NEGATIVE_INFINITY;
  return {
    nextIso(now = Date.now) {
      const raw: unknown = now();
      if (typeof raw !== "number" || !Number.isFinite(raw)) {
        throw new RangeError(`horloge invalide : now() a renvoyé ${String(raw)}`);
      }
      const candidate = Math.max(raw, last + 1);
      if (!Number.isFinite(candidate) || Math.abs(candidate) > MAX_DATE_MS) {
        throw new RangeError(`horloge invalide : instant ${String(candidate)} hors de la plage d'une Date`);
      }
      last = candidate;
      return new Date(candidate).toISOString();
    },
    reset() {
      last = Number.NEGATIVE_INFINITY;
    },
  };
}

const processClock = createMonotonicClock();

export function nextIso(now: () => number = Date.now): string {
  return processClock.nextIso(now);
}

export function resetMonotonicClock(): void {
  processClock.reset();
}

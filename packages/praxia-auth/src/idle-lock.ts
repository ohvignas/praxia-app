// Verrouillage automatique après inactivité + throttling après échecs.
//
// API minimale : pas de couplage Electron, pas de hooks DOM. Le caller détecte
// l'activité (souris/clavier côté renderer, événements OS côté main) et
// appelle `recordActivity()` à chaque tick.
import type { IdleLockOptions, LockState, UnlockThrottleOptions } from "./types.js";

const DEFAULT_IDLE_MS = 15 * 60 * 1000; // 15 min

export class IdleLock {
  private state: LockState = "unlocked";
  private timer: NodeJS.Timeout | null = null;
  private readonly idleMs: number;
  private readonly onLock: () => void;
  private readonly onActivity?: (() => void) | undefined;

  constructor(options: IdleLockOptions) {
    this.idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
    this.onLock = options.onLock;
    this.onActivity = options.onActivity;
  }

  /** Démarre / redémarre le timer d'inactivité. */
  start(): void {
    if (this.state === "throttled") return;
    this.state = "unlocked";
    this.resetTimer();
  }

  /** À appeler à chaque interaction utilisateur. */
  recordActivity(): void {
    if (this.state !== "unlocked") return;
    this.onActivity?.();
    this.resetTimer();
  }

  /** Verrouille manuellement (ex: bouton "Lock now"). */
  lock(): void {
    this.clearTimer();
    if (this.state !== "throttled") this.state = "locked";
    this.onLock();
  }

  /** État courant. */
  getState(): LockState {
    return this.state;
  }

  /** Force l'état throttle (verrou long après N échecs). */
  setThrottled(): void {
    this.clearTimer();
    this.state = "throttled";
  }

  /** Sort de l'état throttle (ex: après expiration). */
  clearThrottle(): void {
    if (this.state === "throttled") {
      this.state = "locked";
    }
  }

  /** Stoppe complètement le timer (cleanup). */
  stop(): void {
    this.clearTimer();
  }

  private resetTimer(): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.lock();
    }, this.idleMs);
    // Permet à Node de quitter même si le timer tourne (Electron renderer)
    this.timer.unref?.();
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

/**
 * Tracker d'échecs de déverrouillage — quand 5 (configurable) ratés
 * consécutifs, retourne `true` pour throttle.
 */
export class UnlockThrottle {
  private failures = 0;
  private throttledUntil: number | null = null;
  private readonly maxFailures: number;
  private readonly throttleMs: number;

  constructor(options: UnlockThrottleOptions = {}) {
    this.maxFailures = options.maxFailures ?? 5;
    this.throttleMs = options.throttleMs ?? 60 * 60 * 1000; // 1 h
  }

  /** Enregistre un échec. Retourne `true` si on bascule en throttle. */
  recordFailure(): boolean {
    this.failures++;
    if (this.failures >= this.maxFailures) {
      this.throttledUntil = Date.now() + this.throttleMs;
      return true;
    }
    return false;
  }

  /** Reset le compteur (succès). */
  recordSuccess(): void {
    this.failures = 0;
    this.throttledUntil = null;
  }

  /** `true` si on doit refuser l'unlock pour cause de throttle actif. */
  isThrottled(): boolean {
    if (this.throttledUntil === null) return false;
    if (Date.now() >= this.throttledUntil) {
      // Expiration : on autorise un essai
      this.throttledUntil = null;
      this.failures = 0;
      return false;
    }
    return true;
  }

  /** Millisecondes restantes avant la fin du throttle. */
  remainingMs(): number {
    if (this.throttledUntil === null) return 0;
    return Math.max(0, this.throttledUntil - Date.now());
  }
}

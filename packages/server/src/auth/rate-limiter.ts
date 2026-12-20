// RateLimiter en mémoire (suffisant pour Mode Server single-node ; pour
// déploiements multi-node, brancher Redis dans une V2).
import type { RateLimiter } from "./login.js";

export interface InMemoryRateLimiterOptions {
  /** Nombre de tentatives autorisées par fenêtre. */
  maxAttempts: number;
  /** Durée de la fenêtre en ms. */
  windowMs: number;
  /** Permet d'injecter Date.now() en test. */
  nowFn?: () => number;
}

interface Entry {
  count: number;
  firstAttemptAt: number;
  blockedUntil: number | null;
}

export class InMemoryRateLimiter implements RateLimiter {
  private readonly entries = new Map<string, Entry>();
  private readonly opts: Required<Omit<InMemoryRateLimiterOptions, "nowFn">> & { nowFn: () => number };

  constructor(options: InMemoryRateLimiterOptions = { maxAttempts: 5, windowMs: 5 * 60 * 1000 }) {
    this.opts = {
      maxAttempts: options.maxAttempts ?? 5,
      windowMs: options.windowMs ?? 5 * 60 * 1000,
      nowFn: options.nowFn ?? Date.now,
    };
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- sync internally but signature is async
  async allow(key: string): Promise<{ allowed: boolean; retryAfterSeconds?: number }> {
    const e = this.entries.get(key);
    const now = this.opts.nowFn();
    if (e?.blockedUntil !== undefined && e.blockedUntil !== null && now < e.blockedUntil) {
      return { allowed: false, retryAfterSeconds: Math.ceil((e.blockedUntil - now) / 1000) };
    }
    return { allowed: true };
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async reportFailure(key: string): Promise<void> {
    const now = this.opts.nowFn();
    const e = this.entries.get(key) ?? { count: 0, firstAttemptAt: now, blockedUntil: null };
    if (now - e.firstAttemptAt > this.opts.windowMs) {
      // reset fenêtre
      e.count = 0;
      e.firstAttemptAt = now;
    }
    e.count++;
    if (e.count >= this.opts.maxAttempts) {
      e.blockedUntil = now + this.opts.windowMs;
    }
    this.entries.set(key, e);
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async reportSuccess(key: string): Promise<void> {
    this.entries.delete(key);
  }
}

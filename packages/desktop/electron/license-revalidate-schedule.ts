// Câblage testable de la revalidation licence (boot + intervalle).
//
// Le tick HTTP vit dans `license-revalidate.ts`. Ici : quand l'appeler, et
// quoi faire du résultat (rafraîchir la grâce / purger le cache).
//
// SÉCURITÉ : `licenseKey` n'est JAMAIS journalisée.

import {
  revalidateLicense,
  type RevalidateLicenseError,
} from "./license-revalidate";

export const LICENSE_REVALIDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;
export const LICENSE_REVALIDATE_BOOT_DELAY_MS = 40_000;

export type LicenseRevalidateContext = {
  baseUrl: string;
  licenseKey: string;
  deviceId: string;
  dir: string;
};

export type LicenseInvalidatedReason = Exclude<RevalidateLicenseError, "network">;

export type ScheduleLicenseRevalidateInput = {
  getContext: () => LicenseRevalidateContext | null;
  onInvalidated: (reason: LicenseInvalidatedReason) => void;
  refreshCache: (dir: string, now: number) => boolean;
  clearCache: (dir: string) => void;
  intervalMs?: number;
  bootDelayMs?: number;
  now?: () => number;
  revalidate?: typeof revalidateLicense;
  setTimeoutFn?: typeof setTimeout;
  setIntervalFn?: typeof setInterval;
  clearTimeoutFn?: typeof clearTimeout;
  clearIntervalFn?: typeof clearInterval;
};

export function scheduleLicenseRevalidate(input: ScheduleLicenseRevalidateInput): {
  dispose: () => void;
} {
  const intervalMs = input.intervalMs ?? LICENSE_REVALIDATE_INTERVAL_MS;
  const bootDelayMs = input.bootDelayMs ?? LICENSE_REVALIDATE_BOOT_DELAY_MS;
  const now = input.now ?? Date.now;
  const revalidate = input.revalidate ?? revalidateLicense;
  const setTimeoutFn = input.setTimeoutFn ?? setTimeout;
  const setIntervalFn = input.setIntervalFn ?? setInterval;
  const clearTimeoutFn = input.clearTimeoutFn ?? clearTimeout;
  const clearIntervalFn = input.clearIntervalFn ?? clearInterval;

  let running = false;
  const tick = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      const ctx = input.getContext();
      if (ctx === null) return;
      const result = await revalidate({
        baseUrl: ctx.baseUrl,
        licenseKey: ctx.licenseKey,
        deviceId: ctx.deviceId,
      });
      if (result.ok) {
        input.refreshCache(ctx.dir, now());
        return;
      }
      if (result.error === "network") return;
      input.clearCache(ctx.dir);
      input.onInvalidated(result.error);
    } catch {
      // Fail-safe : un tick ne doit pas tuer le process principal.
    } finally {
      running = false;
    }
  };

  const bootTimer = setTimeoutFn(() => {
    void tick();
  }, bootDelayMs);
  const intervalTimer = setIntervalFn(() => {
    void tick();
  }, intervalMs);
  intervalTimer.unref?.();
  bootTimer.unref?.();

  return {
    dispose: () => {
      clearTimeoutFn(bootTimer);
      clearIntervalFn(intervalTimer);
    },
  };
}

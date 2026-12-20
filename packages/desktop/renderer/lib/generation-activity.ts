import { useEffect, useSyncExternalStore } from "react";

/**
 * Rédactions en cours (analyse, conclusions). Quitter l'écran de l'affaire les interrompt : « Ouvrir l'article »
 * demande alors confirmation au lieu de couper la rédaction sans prévenir.
 */
let running = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isGenerationRunning(): boolean {
  return running > 0;
}

/** Signale une rédaction en cours tant que `active` est vrai (et jusqu'au démontage). */
export function useReportGeneration(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    running += 1;
    emit();
    return () => {
      running -= 1;
      emit();
    };
  }, [active]);
}

export function useGenerationRunning(): boolean {
  return useSyncExternalStore(subscribe, isGenerationRunning, isGenerationRunning);
}

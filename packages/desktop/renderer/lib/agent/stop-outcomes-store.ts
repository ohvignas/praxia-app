import { create } from "zustand";

/** Issue réelle d'une écriture validée déjà lancée au moment d'« Arrêter », constatée par le serveur (POST /stop). */
export type StopOutcome = "succeeded" | "failed" | "running";

const OUTCOMES: ReadonlySet<string> = new Set<StopOutcome>(["succeeded", "failed", "running"]);

interface StopOutcomesState {
  /** Issue par toolCallId ; absent = inconnue (la carte affiche alors un texte neutre). */
  byToolCall: Record<string, StopOutcome>;
  /** Retient les issues de la réponse de /stop (`actions`) ; ignore toute entrée mal formée. */
  record: (actions: unknown) => void;
  reset: () => void;
}

export const useStopOutcomes = create<StopOutcomesState>((set) => ({
  byToolCall: {},
  record: (actions) => {
    if (!Array.isArray(actions)) return;
    const next: Record<string, StopOutcome> = {};
    for (const a of actions as unknown[]) {
      const { toolCallId, outcome } = (a ?? {}) as { toolCallId?: unknown; outcome?: unknown };
      if (typeof toolCallId === "string" && toolCallId && typeof outcome === "string" && OUTCOMES.has(outcome)) {
        next[toolCallId] = outcome as StopOutcome;
      }
    }
    if (Object.keys(next).length > 0) set((s) => ({ byToolCall: { ...s.byToolCall, ...next } }));
  },
  reset: () => set({ byToolCall: {} }),
}));

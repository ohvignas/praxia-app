import { useEffect, useState } from "react";
import type { PerformanceState } from "@/praxia-bridge";

/** État de santé perf poussé par le main (null tant que rien reçu / hors Electron). */
export function usePerformanceState(): PerformanceState | null {
  const [state, setState] = useState<PerformanceState | null>(null);
  useEffect(() => {
    const bridge = window.praxia;
    if (!bridge?.onPerformanceState) return;
    return bridge.onPerformanceState(setState);
  }, []);
  return state;
}

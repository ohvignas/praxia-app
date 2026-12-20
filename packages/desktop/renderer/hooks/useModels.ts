import { useCallback, useEffect, useRef, useState } from "react";
import { listModels, type ModelDto } from "@/lib/api/models";

export interface UseModelsResult {
  data: readonly ModelDto[];
  loading: boolean;
  error: Error | null;
  /** Relit la liste (ex. après l'installation d'un modèle). */
  reload?: () => void;
}

export interface UseModelsOptions {
  /** Si posé, relance la lecture toutes les `retryMs` ms tant qu'aucun modèle n'est disponible. */
  retryMs?: number;
  /** Relance tant que ce prédicat est vrai (par défaut : liste vide). */
  retryWhile?: (data: readonly ModelDto[]) => boolean;
}

const isEmpty = (data: readonly ModelDto[]): boolean => data.length === 0;

export function useModels(options: UseModelsOptions = {}): UseModelsResult {
  const { retryMs } = options;
  const [state, setState] = useState<Omit<UseModelsResult, "reload">>({ data: [], loading: true, error: null });
  const [attempt, setAttempt] = useState(0);
  const retryWhileRef = useRef(options.retryWhile ?? isEmpty);
  retryWhileRef.current = options.retryWhile ?? isEmpty;
  // Un seul avertissement par série d'échecs (les relances ne doivent pas inonder la console).
  const warnedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const retryLater = (): void => {
      if (retryMs !== undefined) timer = setTimeout(() => setAttempt((n) => n + 1), retryMs);
    };
    listModels()
      .then((res) => {
        if (cancelled) return;
        warnedRef.current = false;
        setState({ data: res.data, loading: false, error: null });
        if (retryWhileRef.current(res.data)) retryLater();
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (!warnedRef.current) {
          warnedRef.current = true;
          console.warn("[useModels] fetch failed:", err);
        }
        setState({ data: [], loading: false, error: err instanceof Error ? err : new Error(String(err)) });
        retryLater();
      });
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [retryMs, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, reload };
}

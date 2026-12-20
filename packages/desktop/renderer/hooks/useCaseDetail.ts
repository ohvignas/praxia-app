import { useEffect, useRef, useState } from "react";
import { getCase } from "@/lib/api/cases";
import type { CaseDto } from "@/lib/api/cases";
import { ApiError } from "@/lib/api/client";

export interface UseCaseDetailResult {
  data: CaseDto | null;
  loading: boolean;
  error: Error | null;
  notFound: boolean;
}

const refreshListeners = new Set<(id: string) => void>();

/**
 * Relit l'affaire dans tous les écrans qui l'affichent (après une modification),
 * sans recharger la fenêtre : une génération en cours et les analyses gardées en
 * mémoire ne sont pas perdues.
 */
export function refreshCaseDetail(id: string): void {
  for (const listener of refreshListeners) listener(id);
}

export function useCaseDetail(id: string | undefined): UseCaseDetailResult {
  const [state, setState] = useState<UseCaseDetailResult>({
    data: null,
    loading: true,
    error: null,
    notFound: false,
  });
  const [version, setVersion] = useState(0);
  const loadedIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!id) return;
    const listener = (changed: string): void => {
      if (changed === id) setVersion((v) => v + 1);
    };
    refreshListeners.add(listener);
    return () => {
      refreshListeners.delete(listener);
    };
  }, [id]);

  useEffect(() => {
    if (!id) {
      setState({ data: null, loading: false, error: null, notFound: true });
      return;
    }
    let cancelled = false;
    // Relecture de la même affaire : on garde l'affichage pendant la requête.
    if (loadedIdRef.current !== id) {
      setState({ data: null, loading: true, error: null, notFound: false });
      loadedIdRef.current = id;
    }
    getCase(id)
      .then((dto) => {
        if (cancelled) return;
        setState({ data: dto, loading: false, error: null, notFound: false });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const notFound = err instanceof ApiError && err.status === 404;
        setState({
          data: null,
          loading: false,
          error: notFound ? null : err instanceof Error ? err : new Error(String(err)),
          notFound,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [id, version]);

  return state;
}

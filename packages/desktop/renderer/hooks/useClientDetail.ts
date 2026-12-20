import { useCallback, useEffect, useRef, useState } from "react";
import { getClient, type ClientDetailResponse } from "@/lib/api/clients";
import { ApiError } from "@/lib/api/client";
import { onClientsChanged } from "@/lib/clients/clients-events";
import { onCasesChanged } from "@/lib/cases/cases-events";

export interface UseClientDetailResult {
  data: ClientDetailResponse | null;
  loading: boolean;
  error: Error | null;
  notFound: boolean;
  reload: () => void;
}

export function useClientDetail(clientId: string | undefined): UseClientDetailResult {
  const [state, setState] = useState<Omit<UseClientDetailResult, "reload">>({
    data: null,
    loading: true,
    error: null,
    notFound: false,
  });
  const loadedFor = useRef<string | undefined>(undefined);
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    const bump = () => setNonce((n) => n + 1);
    const offClients = onClientsChanged(bump);
    const offCases = onCasesChanged(bump);
    return () => {
      offClients();
      offCases();
    };
  }, []);

  useEffect(() => {
    if (!clientId) {
      setState({ data: null, loading: false, error: null, notFound: true });
      return;
    }
    let cancelled = false;
    // Autre client : on repart de zéro. Simple rechargement : on garde `data` (onglet monté).
    const sameClient = loadedFor.current === clientId;
    setState((s) => ({ data: sameClient ? s.data : null, loading: true, error: null, notFound: false }));
    getClient(clientId)
      .then((data) => {
        if (!cancelled) loadedFor.current = clientId;
        if (!cancelled) setState({ data, loading: false, error: null, notFound: false });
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
  }, [clientId, nonce]);

  return { ...state, reload };
}

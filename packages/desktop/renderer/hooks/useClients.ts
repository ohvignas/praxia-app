import { useCallback, useEffect, useState } from "react";
import { listClients, type ClientDto } from "@/lib/api/clients";
import { onClientsChanged } from "@/lib/clients/clients-events";

export interface UseClientsResult {
  data: readonly ClientDto[];
  loading: boolean;
  error: Error | null;
  reload: () => void;
}

export function useClients(enabled = true): UseClientsResult {
  const [state, setState] = useState<Omit<UseClientsResult, "reload">>({
    data: [],
    loading: enabled,
    error: null,
  });
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => onClientsChanged(() => setNonce((n) => n + 1)), []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    listClients()
      .then((res) => {
        if (!cancelled) setState({ data: res.data, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState({
            data: [],
            loading: false,
            error: err instanceof Error ? err : new Error(String(err)),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [nonce, enabled]);

  return { ...state, reload };
}

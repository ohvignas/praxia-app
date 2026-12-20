import { useCallback, useEffect, useState } from "react";
import { listAgentDefs, getAgentDef, type AgentDefDto } from "@/lib/api/agents";

export interface UseAgentDefsResult {
  data: readonly AgentDefDto[];
  loading: boolean;
  error: Error | null;
  reload: () => void;
}

export function useAgentDefs(): UseAgentDefsResult {
  const [state, setState] = useState<Omit<UseAgentDefsResult, "reload">>({ data: [], loading: true, error: null });
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    listAgentDefs()
      .then((res) => {
        if (cancelled) return;
        setState({ data: res.data, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn("[useAgentDefs] fetch failed (backend unreachable):", err);
        setState({ data: [], loading: false, error: err instanceof Error ? err : new Error(String(err)) });
      });
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  return { ...state, reload };
}

export interface UseAgentDefResult {
  data: AgentDefDto | null;
  loading: boolean;
  error: Error | null;
}

export function useAgentDef(id: string | undefined): UseAgentDefResult {
  const [state, setState] = useState<UseAgentDefResult>({ data: null, loading: Boolean(id), error: null });

  useEffect(() => {
    if (!id) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    let cancelled = false;
    setState({ data: null, loading: true, error: null });
    getAgentDef(id)
      .then((dto) => {
        if (cancelled) return;
        setState({ data: dto, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({ data: null, loading: false, error: err instanceof Error ? err : new Error(String(err)) });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return state;
}

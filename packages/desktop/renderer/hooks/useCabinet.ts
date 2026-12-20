import { useCallback, useEffect, useState } from "react";
import { getCabinet, type CabinetDto } from "@/lib/api/cabinet";

export interface UseCabinetResult {
  data: CabinetDto | null;
  loading: boolean;
  /** Set when the backend was unreachable. NO mock fallback. */
  error: Error | null;
  reload: () => void;
}

export function useCabinet(): UseCabinetResult {
  const [state, setState] = useState<Omit<UseCabinetResult, "reload">>({
    data: null,
    loading: true,
    error: null,
  });
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    getCabinet()
      .then((data) => {
        if (cancelled) return;
        setState({ data, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn("[useCabinet] fetch failed (backend unreachable):", err);
        setState({ data: null, loading: false, error: err instanceof Error ? err : new Error(String(err)) });
      });
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  return { ...state, reload };
}

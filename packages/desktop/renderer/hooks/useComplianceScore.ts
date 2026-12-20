import { useCallback, useEffect, useState } from "react";
import { getScore, type ScoreDto } from "@/lib/api/score";

export interface UseComplianceScoreResult {
  data: ScoreDto | null;
  loading: boolean;
  error: Error | null;
  /** Re-fetch the cabinet compliance score. */
  reload: () => void;
}

/**
 * Fetches the cabinet-wide compliance score from `/v1/score`.
 * The score is per-cabinet (not per-case), so the same value is shown
 * across cases. `breakdown` may be empty when the backend has no sub-signals.
 */
export function useComplianceScore(): UseComplianceScoreResult {
  const [state, setState] = useState<Omit<UseComplianceScoreResult, "reload">>({
    data: null,
    loading: true,
    error: null,
  });
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    setState({ data: null, loading: true, error: null });
    getScore()
      .then((score) => {
        if (cancelled) return;
        setState({ data: score, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          data: null,
          loading: false,
          error: err instanceof Error ? err : new Error(String(err)),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  return { ...state, reload };
}

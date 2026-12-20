import { useCallback, useEffect, useState } from "react";
import { listCases, mapCaseDtoToFixture } from "@/lib/api/cases";
import { onCasesChanged } from "@/lib/cases/cases-events";
import type { CaseFixture } from "@/lib/fixtures/cases";

export interface UseCasesResult {
  data: readonly CaseFixture[];
  loading: boolean;
  /** Set when the backend was unreachable. The list stays empty — NO mock fallback. */
  error: Error | null;
  /** Re-fetch the list from the backend (e.g. after creating a case). */
  reload: () => void;
}

export function useCases(): UseCasesResult {
  const [state, setState] = useState<Omit<UseCasesResult, "reload">>({
    data: [],
    loading: true,
    error: null,
  });
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  // Refetch whenever any part of the app signals the case set changed (create,
  // delete…) so the list AND the sidebar count stay in sync.
  useEffect(() => onCasesChanged(() => setNonce((n) => n + 1)), []);

  useEffect(() => {
    let cancelled = false;
    listCases()
      .then((res) => {
        if (cancelled) return;
        const mapped = res.data.map(mapCaseDtoToFixture);
        setState({ data: mapped, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // Honest failure: backend unreachable → empty list + error, never fake data.
        console.warn("[useCases] fetch failed (backend unreachable):", err);
        setState({
          data: [],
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

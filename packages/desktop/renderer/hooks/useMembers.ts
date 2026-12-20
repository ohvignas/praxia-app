import { useCallback, useEffect, useState } from "react";
import { listMembers, type MemberDto } from "@/lib/api/members";

export interface UseMembersResult {
  data: readonly MemberDto[];
  loading: boolean;
  /** Set when the backend was unreachable. Stays empty — NO mock fallback. */
  error: Error | null;
  reload: () => void;
}

export function useMembers(): UseMembersResult {
  const [state, setState] = useState<Omit<UseMembersResult, "reload">>({
    data: [],
    loading: true,
    error: null,
  });
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    listMembers()
      .then((res) => {
        if (cancelled) return;
        setState({ data: res.data, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn("[useMembers] fetch failed (backend unreachable):", err);
        setState({ data: [], loading: false, error: err instanceof Error ? err : new Error(String(err)) });
      });
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  return { ...state, reload };
}

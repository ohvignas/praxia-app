import { useCallback, useEffect, useState } from "react";
import { listThreads, type MailThreadDto } from "@/lib/api/mail";
import { onMailChanged } from "@/lib/mail/mail-events";

export interface UseMailThreadsResult {
  data: readonly MailThreadDto[];
  loading: boolean;
  /** Set when the backend was unreachable. Stays empty — NO mock fallback. */
  error: Error | null;
  reload: () => void;
}

export function useMailThreads(accountId: string | null, folderId: string | null): UseMailThreadsResult {
  const [state, setState] = useState<Omit<UseMailThreadsResult, "reload">>({
    data: [],
    loading: accountId !== null && folderId !== null,
    error: null,
  });
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => onMailChanged(() => setNonce((n) => n + 1)), []);

  useEffect(() => {
    if (accountId === null || folderId === null) {
      setState({ data: [], loading: false, error: null });
      return;
    }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    listThreads(accountId, folderId)
      .then((res) => {
        if (cancelled) return;
        setState({ data: res.data, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn("[useMailThreads] fetch failed (backend unreachable):", err);
        setState({ data: [], loading: false, error: err instanceof Error ? err : new Error(String(err)) });
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, folderId, nonce]);

  return { ...state, reload };
}

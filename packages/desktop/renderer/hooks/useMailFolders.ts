import { useCallback, useEffect, useState } from "react";
import { listFolders, type MailFolderDto } from "@/lib/api/mail";

export interface UseMailFoldersResult {
  data: readonly MailFolderDto[];
  loading: boolean;
  /** Set when the backend was unreachable. Stays empty — NO mock fallback. */
  error: Error | null;
  reload: () => void;
}

export function useMailFolders(accountId: string | null): UseMailFoldersResult {
  const [state, setState] = useState<Omit<UseMailFoldersResult, "reload">>({
    data: [],
    loading: accountId !== null,
    error: null,
  });
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (accountId === null) {
      setState({ data: [], loading: false, error: null });
      return;
    }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    listFolders(accountId)
      .then((res) => {
        if (cancelled) return;
        setState({ data: res.data, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn("[useMailFolders] fetch failed (backend unreachable):", err);
        setState({ data: [], loading: false, error: err instanceof Error ? err : new Error(String(err)) });
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, nonce]);

  return { ...state, reload };
}

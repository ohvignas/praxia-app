import { useCallback, useEffect, useState } from "react";
import { listMailAccounts, type MailAccountDto } from "@/lib/api/mail";
import { onMailChanged } from "@/lib/mail/mail-events";

export interface UseMailAccountsResult {
  data: readonly MailAccountDto[];
  loading: boolean;
  /** Set when the backend was unreachable. Stays empty — NO mock fallback. */
  error: Error | null;
  reload: () => void;
}

export function useMailAccounts(): UseMailAccountsResult {
  const [state, setState] = useState<Omit<UseMailAccountsResult, "reload">>({
    data: [],
    loading: true,
    error: null,
  });
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => onMailChanged(() => setNonce((n) => n + 1)), []);

  useEffect(() => {
    let cancelled = false;
    listMailAccounts()
      .then((res) => {
        if (cancelled) return;
        setState({ data: res.data, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn("[useMailAccounts] fetch failed (backend unreachable):", err);
        setState({ data: [], loading: false, error: err instanceof Error ? err : new Error(String(err)) });
      });
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  return { ...state, reload };
}

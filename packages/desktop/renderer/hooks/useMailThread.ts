import { useCallback, useEffect, useState } from "react";
import { getThread, type MailThreadDto, type MailMessageDto } from "@/lib/api/mail";
import { onMailChanged } from "@/lib/mail/mail-events";

export interface MailThreadDetail {
  thread: MailThreadDto;
  messages: MailMessageDto[];
}

export interface UseMailThreadResult {
  data: MailThreadDetail | null;
  loading: boolean;
  /** Set when the backend was unreachable. Stays null — NO mock fallback. */
  error: Error | null;
  reload: () => void;
}

export function useMailThread(threadId: string | null): UseMailThreadResult {
  const [state, setState] = useState<Omit<UseMailThreadResult, "reload">>({
    data: null,
    loading: threadId !== null,
    error: null,
  });
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => onMailChanged(() => setNonce((n) => n + 1)), []);

  useEffect(() => {
    if (threadId === null) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    getThread(threadId)
      .then((res) => {
        if (cancelled) return;
        setState({ data: res, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn("[useMailThread] fetch failed (backend unreachable):", err);
        setState({ data: null, loading: false, error: err instanceof Error ? err : new Error(String(err)) });
      });
    return () => {
      cancelled = true;
    };
  }, [threadId, nonce]);

  return { ...state, reload };
}

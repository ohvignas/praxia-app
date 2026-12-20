import { useCallback, useEffect, useState } from "react";
import {
  getWebSearchSettings,
  type WebSearchSettingsView,
} from "@/lib/api/web-search-settings";

export interface UseWebSearchSettingsResult {
  data: WebSearchSettingsView | null;
  loading: boolean;
  /** Set when the backend was unreachable. Stays null — NO mock fallback. */
  error: Error | null;
  reload: () => void;
}

export function useWebSearchSettings(): UseWebSearchSettingsResult {
  const [state, setState] = useState<Omit<UseWebSearchSettingsResult, "reload">>({
    data: null,
    loading: true,
    error: null,
  });
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    getWebSearchSettings()
      .then((res) => {
        if (cancelled) return;
        setState({ data: res, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn("[useWebSearchSettings] fetch failed (backend unreachable):", err);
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

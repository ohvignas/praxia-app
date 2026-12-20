import { useCallback, useEffect, useState } from "react";
import type { StorageInfo } from "../praxia-bridge.d";

export interface UseStorageInfoResult {
  /** True until the first fetch settles. */
  loading: boolean;
  /** Real storage info from the Electron bridge. null = bridge unavailable or fetch failed. */
  info: StorageInfo | null;
  /** True when the native bridge (`window.praxia`) is absent (dev browser / tests). */
  unavailable: boolean;
  error: Error | null;
  /** Opens the native folder picker to change the data root, then refreshes. */
  chooseStorage: () => Promise<void>;
}

// Toutes les instances montées relisent après un changement côté main (ex. taille du
// contexte appliquée) : sans ça, jauge et en-têtes gardaient l'ancien num_ctx.
const staleListeners = new Set<() => void>();

/** Signale que `getStorageInfo` a changé (contexte, modèle) : chaque hook monté relit. */
export function notifyStorageInfoChanged(): void {
  for (const l of staleListeners) l();
}

/** Reads the real on-disk storage configuration via `window.praxia.getStorageInfo`. */
export function useStorageInfo(): UseStorageInfoResult {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;

  const [loading, setLoading] = useState<boolean>(Boolean(bridge));
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(() => {
    if (!bridge) return;
    setLoading(true);
    bridge
      .getStorageInfo()
      .then((res) => {
        setInfo(res);
        setError(null);
      })
      .catch((err: unknown) => {
        const e = err instanceof Error ? err : new Error(String(err));
        console.warn("[useStorageInfo] getStorageInfo failed:", e);
        setError(e);
      })
      .finally(() => setLoading(false));
  }, [bridge]);

  useEffect(() => {
    refresh();
    staleListeners.add(refresh);
    return () => {
      staleListeners.delete(refresh);
    };
  }, [refresh]);

  const chooseStorage = useCallback(async () => {
    if (!bridge) return;
    // Toujours résoudre : si le picker natif rejette, on capture l'erreur ici
    // pour ne jamais laisser un appelant (état "busy" local) bloqué.
    try {
      const res = await bridge.chooseStorage();
      if (res.configured) refresh();
    } catch (err: unknown) {
      const e = err instanceof Error ? err : new Error(String(err));
      console.warn("[useStorageInfo] chooseStorage failed:", e);
      setError(e);
    }
  }, [bridge, refresh]);

  return { loading, info, unavailable: !bridge, error, chooseStorage };
}

import { useEffect, useState } from "react";

export interface UsePremiumResult {
  premium: boolean;
  loading: boolean;
}

/** True quand la licence active est de palier "premium". Dégrade en false hors Electron. */
export function usePremium(): UsePremiumResult {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const [premium, setPremium] = useState(false);
  const [loading, setLoading] = useState<boolean>(Boolean(bridge?.getLicenseStatus));

  useEffect(() => {
    if (!bridge?.getLicenseStatus) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    bridge
      .getLicenseStatus()
      .then((s) => {
        if (!cancelled) setPremium(s.tier === "premium");
      })
      .catch((err: unknown) => console.warn("[usePremium] failed:", err))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  return { premium, loading };
}

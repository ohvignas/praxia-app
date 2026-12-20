import { useEffect, useState } from "react";
import type { AccountIdentity } from "../praxia-bridge.d";

export interface UseAccountIdentityResult {
  /** Compte praxia.illith.com rattaché (email/siège/statut), ou null. */
  identity: AccountIdentity | null;
  loading: boolean;
  /** True quand le pont natif est absent (dev navigateur / tests). */
  unavailable: boolean;
}

/**
 * Lit l'identité du compte rattaché via la licence (`window.praxia.getAccountIdentity`).
 * Dégrade proprement hors Electron : `unavailable` true, `identity` null.
 */
export function useAccountIdentity(): UseAccountIdentityResult {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const supported = Boolean(bridge?.getAccountIdentity);
  const [identity, setIdentity] = useState<AccountIdentity | null>(null);
  const [loading, setLoading] = useState<boolean>(supported);

  useEffect(() => {
    if (!bridge?.getAccountIdentity) return;
    let cancelled = false;
    bridge
      .getAccountIdentity()
      .then((res) => {
        if (!cancelled) setIdentity(res);
      })
      .catch((err: unknown) => {
        console.warn("[useAccountIdentity] failed:", err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  return { identity, loading, unavailable: !supported };
}

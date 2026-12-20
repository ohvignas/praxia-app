import { useCallback, useEffect, useRef, useState } from "react";
import type { LegalApiHealthResult } from "../praxia-bridge.d";
import { LEGAL_API_POLL_MS } from "@/lib/legal-api-status";

export interface UseLegalApiHealthResult {
  /** `null` tant que la première sonde n'a pas répondu. */
  result: LegalApiHealthResult | null;
  /** Vrai si le pont natif est absent (navigateur de dev, tests). */
  unavailable: boolean;
  checking: boolean;
  refresh: () => void;
}

/**
 * État du serveur juridique en ligne, sondé à l'ouverture puis toutes les `LEGAL_API_POLL_MS`,
 * et aussitôt au retour du réseau (`online`) ou quand la fenêtre redevient visible.
 */
export function useLegalApiHealth(pollMs: number = LEGAL_API_POLL_MS): UseLegalApiHealthResult {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const probe = bridge?.getLegalApiHealth;
  const [result, setResult] = useState<LegalApiHealthResult | null>(null);
  const [checking, setChecking] = useState(false);
  const inFlight = useRef(false);
  // Une demande arrivée pendant une sonde (retour du réseau…) est rejouée à sa fin.
  const pending = useRef(false);
  const alive = useRef(true);

  const refresh = useCallback(() => {
    if (!probe) return;
    if (inFlight.current) {
      pending.current = true;
      return;
    }
    inFlight.current = true;
    setChecking(true);
    probe()
      .then((r) => {
        if (alive.current) setResult(r);
      })
      .catch(() => {
        // Le main ne lève jamais ; un échec IPC vaut « hors ligne » (jamais d'état inventé).
        if (alive.current) setResult({ kind: "offline", checkedAt: new Date().toISOString() });
      })
      .finally(() => {
        inFlight.current = false;
        if (alive.current) setChecking(false);
        if (pending.current && alive.current) {
          pending.current = false;
          refreshRef.current();
        }
      });
  }, [probe]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    alive.current = true;
    refresh();
    const timer = setInterval(refresh, pollMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive.current = false;
      clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, pollMs]);

  return { result, unavailable: !probe, checking, refresh };
}

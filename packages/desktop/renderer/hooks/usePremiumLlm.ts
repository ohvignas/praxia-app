import { useCallback, useEffect, useState } from "react";
import { setPremiumLlmActive } from "@/hooks/useAiModelSettings";

export interface UsePremiumLlmResult {
  /** L'avocat a-t-il consenti au routage cloud souverain ? false par défaut. */
  consent: boolean;
  /** Le palier de licence permet-il l'IA premium ? */
  premium: boolean;
  loading: boolean;
  /** Enregistre le consentement via le pont natif et reflète l'état renvoyé. */
  setConsent: (next: boolean) => Promise<void>;
}

/**
 * Lit l'état du consentement « IA premium (cloud souverain) » exposé par le pont
 * natif. Dégrade honnêtement hors Electron (loading→false, consent=false) :
 * aucune donnée simulée.
 */
export function usePremiumLlm(): UsePremiumLlmResult {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const [consent, setConsentState] = useState(false);
  const [premium, setPremium] = useState(false);
  const [loading, setLoading] = useState<boolean>(
    typeof bridge?.getPremiumLlmState === "function",
  );

  useEffect(() => {
    if (!bridge?.getPremiumLlmState) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    bridge
      .getPremiumLlmState()
      .then((state) => {
        if (cancelled) return;
        setConsentState(state.consent);
        setPremium(state.premium);
      })
      .catch((err: unknown) => console.warn("[usePremiumLlm] failed:", err))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  const setConsent = useCallback(
    async (next: boolean) => {
      if (!bridge?.setPremiumLlmConsent) return;
      try {
        const state = await bridge.setPremiumLlmConsent(next);
        setConsentState(state.consent);
        setPremium(state.premium);
        // Tableau de bord, barre latérale, en-têtes : la confidentialité affichée suit le choix.
        setPremiumLlmActive(state.premium && state.consent);
      } catch (err: unknown) {
        console.warn("[usePremiumLlm] setConsent failed:", err);
      }
    },
    [bridge],
  );

  return { consent, premium, loading, setConsent };
}

import { useCallback, useEffect, useState } from "react";
import { setTelemetryConsent } from "@/lib/telemetry";

const STORAGE_KEY = "praxia-telemetry-consent";

function readConsent(): boolean {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(STORAGE_KEY) === "true";
}

export interface UseTelemetryConsentResult {
  consent: boolean;
  setConsent: (granted: boolean) => void;
}

export function useTelemetryConsent(): UseTelemetryConsentResult {
  const [consent, setConsentState] = useState<boolean>(readConsent);

  // Keep the telemetry module in sync on mount + whenever consent changes.
  useEffect(() => {
    setTelemetryConsent(consent);
  }, [consent]);

  const setConsent = useCallback((granted: boolean) => {
    setConsentState(granted);
    try { localStorage.setItem(STORAGE_KEY, granted ? "true" : "false"); } catch { /* ignore */ }
    setTelemetryConsent(granted);
  }, []);

  return { consent, setConsent };
}

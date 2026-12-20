import { useCallback, useEffect, useState } from "react";
import type { JurisdictionId, LegalKnowledgeStatus } from "../praxia-bridge.d";

export const JURISDICTION_LABELS: Record<JurisdictionId, string> = {
  FR: "France",
  "CA-FED": "Canada (fédéral)",
  "CA-QC": "Québec",
  "US-FED": "États-Unis (fédéral)",
  "US-CA": "États-Unis (Californie)",
  "US-NY": "États-Unis (New York)",
};

export interface UseLegalKnowledgeResult {
  /** True until the first fetch settles. */
  loading: boolean;
  /** True while an install/select operation is in flight. */
  busy: boolean;
  /** Real legal-knowledge status from the Electron bridge. null = bridge unavailable. */
  status: LegalKnowledgeStatus | null;
  /** True when the native bridge (`window.praxia`) is absent (dev browser / tests). */
  unavailable: boolean;
  error: Error | null;
  /** Selects a jurisdiction then refreshes status. */
  selectJurisdiction: (id: JurisdictionId) => Promise<void>;
  /** Triggers (re)install of the selected pack then refreshes status. */
  install: () => Promise<void>;
  /** Re-lit le statut (ex. quand un téléchargement vient de se terminer). */
  refresh: () => void;
}

/** Reads the real legal-knowledge pack status via `window.praxia.getLegalKnowledgeStatus`. */
export function useLegalKnowledge(): UseLegalKnowledgeResult {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;

  const [loading, setLoading] = useState<boolean>(Boolean(bridge));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<LegalKnowledgeStatus | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(() => {
    if (!bridge) return;
    setLoading(true);
    bridge
      .getLegalKnowledgeStatus()
      .then((res) => {
        setStatus(res);
        setError(null);
      })
      .catch((err: unknown) => {
        const e = err instanceof Error ? err : new Error(String(err));
        console.warn("[useLegalKnowledge] getLegalKnowledgeStatus failed:", e);
        setError(e);
      })
      .finally(() => setLoading(false));
  }, [bridge]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const selectJurisdiction = useCallback(
    async (id: JurisdictionId) => {
      if (!bridge) return;
      setBusy(true);
      try {
        const next = await bridge.setLegalJurisdiction(id);
        setStatus(next);
      } finally {
        setBusy(false);
      }
    },
    [bridge],
  );

  const install = useCallback(async () => {
    if (!bridge) return;
    setBusy(true);
    try {
      await bridge.installLegalKnowledge();
      const next = await bridge.getLegalKnowledgeStatus();
      setStatus(next);
    } finally {
      setBusy(false);
    }
  }, [bridge]);

  return {
    loading,
    busy,
    status,
    unavailable: !bridge,
    error,
    selectJurisdiction,
    install,
    refresh,
  };
}

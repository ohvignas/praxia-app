import { useCallback, useEffect, useRef, useState } from "react";
import type { CaseGenerationKind } from "@/lib/api/caseGenerations";
import { saveGeneration, type StoredGeneration } from "@/lib/generation-memory";

export interface UseGenerationSaveResult {
  /** Dernier enregistrement refusé ou injoignable : le texte n'est qu'en mémoire. */
  saveFailed: boolean;
  /** Enregistre une génération terminée. */
  save: (entry: StoredGeneration) => void;
  /** Renvoie la dernière génération au serveur. */
  retrySave: () => void;
}

/** Enregistrement d'une génération d'affaire avec état d'échec visible. */
export function useGenerationSave(caseId: string | undefined, kind: CaseGenerationKind): UseGenerationSaveResult {
  const [saveFailed, setSaveFailed] = useState(false);
  const lastRef = useRef<StoredGeneration | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Autre affaire ou autre génération : on oublie l'échec et le texte précédents, pour que
  // « Réessayer » n'écrive jamais le texte de l'affaire A sous l'affaire B (et qu'une réponse
  // tardive de A ne marque pas B en échec).
  useEffect(() => {
    lastRef.current = null;
    setSaveFailed(false);
  }, [caseId, kind]);

  const send = useCallback(
    (entry: StoredGeneration) => {
      if (!caseId) return;
      lastRef.current = entry;
      setSaveFailed(false);
      void saveGeneration(caseId, kind, entry).then((ok) => {
        if (mountedRef.current && lastRef.current === entry) setSaveFailed(!ok);
      });
    },
    [caseId, kind],
  );

  const retrySave = useCallback(() => {
    if (lastRef.current) send(lastRef.current);
  }, [send]);

  return { saveFailed, save: send, retrySave };
}

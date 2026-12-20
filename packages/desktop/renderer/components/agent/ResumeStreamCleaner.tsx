import { useEffect, useRef } from "react";
import { useAuiState } from "@assistant-ui/react";
import type { ResumableClientStorage } from "@assistant-ui/react-ai-sdk";

/**
 * Nettoie l'id de stream resumable dès qu'un run se termine sur CE fil, et au
 * démontage si un run est en cours (suppression du fil / navigation hors agent).
 */
export function ResumeStreamCleaner({ storage }: { storage: ResumableClientStorage }) {
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const wasRunning = useRef(false);

  useEffect(() => {
    if (wasRunning.current && !isRunning) storage.clear();
    wasRunning.current = isRunning;
  }, [isRunning, storage]);

  useEffect(() => {
    return () => {
      if (wasRunning.current) storage.clear();
    };
  }, [storage]);

  return null;
}

/** @internal — tests unitaires */
export { ResumeStreamCleaner as ResumeStreamCleanerForTest };

import { useCallback, useEffect, useRef, useState } from "react";

const TWELVE_HOURS_MS = 12 * 3_600_000;

const keyOf = (caseId: string): string => `praxia:stopwatch:${caseId}`;

/** Début mémorisé (ms epoch), ou null s'il n'y en a pas, s'il est illisible, ou si le stockage est inaccessible. */
function readStart(caseId: string): number | null {
  try {
    const raw = localStorage.getItem(keyOf(caseId));
    if (raw === null) return null;
    const value = Number(raw);
    if (Number.isFinite(value) && value > 0) return value;
    localStorage.removeItem(keyOf(caseId));
  } catch {
    // Stockage inaccessible : le chronomètre reste en mémoire pour cette session.
  }
  return null;
}

function writeStart(caseId: string, startedAt: number | null): void {
  try {
    if (startedAt === null) localStorage.removeItem(keyOf(caseId));
    else localStorage.setItem(keyOf(caseId), String(startedAt));
  } catch {
    // Idem : pas de persistance, mais le chronomètre fonctionne.
  }
}

export interface UseStopwatchResult {
  running: boolean;
  elapsedMs: number;
  start: () => void;
  /** Arrête le chronomètre et rend la durée à proposer. N'enregistre rien. */
  stop: () => { minutes: number; needsConfirm: boolean };
  /** Arrête et oublie le chronomètre, sans durée. */
  reset: () => void;
}

/**
 * Chronomètre d'une affaire. Le début est gardé dans `localStorage` : le chronomètre continue
 * quand on change d'onglet ou qu'on ferme la fenêtre. Un seul chronomètre par affaire.
 */
export function useStopwatch(caseId: string): UseStopwatchResult {
  const [state, setState] = useState(() => ({ id: caseId, startedAt: readStart(caseId) }));
  const [now, setNow] = useState(() => Date.now());
  let current = state;
  if (state.id !== caseId) {
    current = { id: caseId, startedAt: readStart(caseId) };
    setState(current);
  }
  const startedAtRef = useRef(current.startedAt);
  startedAtRef.current = current.startedAt;
  const running = current.startedAt !== null;

  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running, caseId]);

  const begin = useCallback(
    (startedAt: number | null) => {
      startedAtRef.current = startedAt;
      writeStart(caseId, startedAt);
      setState({ id: caseId, startedAt });
      setNow(Date.now());
    },
    [caseId],
  );

  const start = useCallback(() => {
    if (startedAtRef.current === null) begin(Date.now());
  }, [begin]);

  const stop = useCallback(() => {
    const startedAt = startedAtRef.current;
    const ms = startedAt === null ? 0 : Math.max(0, Date.now() - startedAt);
    begin(null);
    return { minutes: Math.max(1, Math.round(ms / 60_000)), needsConfirm: ms > TWELVE_HOURS_MS };
  }, [begin]);

  const reset = useCallback(() => begin(null), [begin]);

  const elapsedMs = current.startedAt === null ? 0 : Math.max(0, now - current.startedAt);
  return { running, elapsedMs, start, stop, reset };
}

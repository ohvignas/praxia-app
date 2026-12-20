/**
 * Lightweight pub/sub so every `useCases()` instance (cases list AND sidebar)
 * refetches when the case set changes (e.g. after creating a case). Avoids a
 * stale sidebar count without a full shared store.
 */
const listeners = new Set<() => void>();

/** Subscribe to "cases changed" events. Returns an unsubscribe function. */
export function onCasesChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Notify all subscribers that the case set changed (created/updated/deleted). */
export function emitCasesChanged(): void {
  for (const fn of listeners) fn();
}

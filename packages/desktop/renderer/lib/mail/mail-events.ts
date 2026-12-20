// Pub/sub léger : chaque hook mail (comptes/threads/thread) se rafraîchit quand
// l'auto-sync signale un changement. Évite un store partagé.
const listeners = new Set<() => void>();

export function onMailChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function emitMailChanged(): void {
  for (const fn of listeners) fn();
}

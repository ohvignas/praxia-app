type Listener = () => void;
const listeners = new Set<Listener>();

export function onClientsChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitClientsChanged(): void {
  for (const fn of listeners) fn();
}

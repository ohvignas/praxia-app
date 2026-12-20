// L'app de bureau lance le backend avec un canal IPC (quatrième descripteur `ipc`). Quand l'app meurt (arrêt forcé,
// plantage), le canal se ferme : sans cette sortie, le backend reste en vie, orphelin, et garde la base ouverte (#494).
// On sort par `exit(0)` : l'arrêt normal par l'app est déjà un SIGTERM sans gestionnaire, donc la même mort brutale,
// que SQLite encaisse. Pas d'envoi sur un canal fermé (donc pas de `exitAfterIpcFlush`).

export type ParentChannel = Pick<NodeJS.Process, "once" | "connected"> & { send?: unknown };

export function exitWhenParentDisconnects(
  proc: ParentChannel = process,
  exit: (code: number) => void = (code) => process.exit(code),
): boolean {
  // Sans canal IPC (banc de test, dev-server lancé à la main), il n'y a pas de parent à surveiller.
  if (typeof proc.send !== "function" || !proc.connected) return false;
  proc.once("disconnect", () => exit(0));
  return true;
}

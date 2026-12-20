import type { ResumableClientStorage } from "@assistant-ui/react-ai-sdk";

/** Log opt-in : activer via `window.__PRAXIA_AGENT_DEBUG = true` dans la console. */
function dbg(event: string, detail: unknown): void {
  if ((globalThis as { __PRAXIA_AGENT_DEBUG?: boolean }).__PRAXIA_AGENT_DEBUG) {
    console.debug(`[resume] ${event}`, detail);
  }
}

/** Cle sessionStorage de la reprise, scopee par surface ET par fil (anti-fuite inter-conversation). */
export function threadResumeKey(baseKey: string, threadId: string): string {
  return `${baseKey}.${threadId}`;
}

/**
 * Stockage de l'id de stream resumable PAR THREAD. Chaque conversation lit/ecrit
 * SA propre case `${baseKey}.${threadId}` : une conversation neuve lit du vide et
 * ne peut donc JAMAIS reprendre le flux d'une autre conversation du meme espace.
 * `getThreadId` renvoie l'id du fil ACTIF au moment de l'appel (ref tenue a jour
 * par le runtime). Sans fil actif : no-op sur (get/set/clear).
 */
export function createThreadScopedResumeStorage(
  baseKey: string,
  getThreadId: () => string | undefined,
): ResumableClientStorage {
  return {
    getStreamId() {
      const tid = getThreadId();
      if (!tid) return null;
      try {
        const value = window.sessionStorage.getItem(threadResumeKey(baseKey, tid));
        dbg("get", { tid, value });
        return value;
      } catch {
        return null;
      }
    },
    setStreamId(id: string) {
      const tid = getThreadId();
      if (!tid) return;
      try {
        dbg("set", { tid, id });
        window.sessionStorage.setItem(threadResumeKey(baseKey, tid), id);
      } catch {
        /* sessionStorage indisponible : on perd juste la reprise auto. */
      }
    },
    clear() {
      const tid = getThreadId();
      if (!tid) return;
      try {
        dbg("clear", { tid });
        window.sessionStorage.removeItem(threadResumeKey(baseKey, tid));
      } catch {
        /* idem */
      }
    },
  };
}

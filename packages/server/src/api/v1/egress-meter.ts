import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Ce qui est réellement parti du Mac, pour l'audit : une requête n'est notée qu'au moment où le `fetch` part, pas
 * quand l'outil est appelé (un refus avant l'envoi, un arrêt déjà demandé ou une erreur de préparation n'envoient
 * rien). `whenSent(mark, call)` exécute `call` ; tout `meteredFetch` lancé pendant cet appel, y compris dans ses
 * suites asynchrones, appelle `mark` juste avant d'envoyer.
 */
const current = new AsyncLocalStorage<() => void>();

export function whenSent<T>(mark: () => void, call: () => T): T {
  return current.run(mark, call);
}

/**
 * `fetch` compté : note l'envoi auprès de l'appel en cours. Une requête dont le signal est déjà arrêté ne part pas, et
 * la sonde `/health` (aucun terme envoyé) n'est pas comptée.
 */
export function meteredFetch(inner: typeof fetch = (input, init) => fetch(input, init)): typeof fetch {
  return (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const probe = /\/health(\?|$)/.test(url);
    if (!probe && init?.signal?.aborted !== true) current.getStore()?.();
    return inner(input, init);
  };
}

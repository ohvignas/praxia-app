/**
 * Passage d'un résultat de route (`RouteOutcome`) à la réponse HTTP, et réglage CORS du backend local. À part de
 * `dev-server.ts` pour être testés sur une vraie réponse HTTP.
 */
import type { CorsOptions } from "cors";
import type { Request, RequestHandler } from "express";

import { RESUMABLE_STREAM_ID_HEADER } from "./api/v1/praxia/agent/resumable.js";
import { isAllowedCorsOrigin } from "./cors-origins.js";

export interface RouteOutcome {
  status: number;
  body?: unknown;
  stream?: AsyncIterable<string>;
  /** En-têtes à poser (ex. `Retry-After` sur un 429). */
  headers?: Record<string, string>;
}

export function corsOptions(allowedOrigins: ReadonlySet<string>): CorsOptions {
  return {
    origin(origin, callback) {
      if (isAllowedCorsOrigin(origin, allowedOrigins)) {
        callback(null, true);
        return;
      }
      callback(new Error("origin not allowed"));
    },
    // Le renderer (origine distincte du backend :3001) doit pouvoir LIRE ces en-têtes :
    // - l'id de stream resumable renvoyé par /v1/agent/chat (sinon la reprise après reload ne part pas) ;
    // - `Retry-After` d'un 429 (sinon l'écran ne peut pas dire combien de temps attendre).
    exposedHeaders: [RESUMABLE_STREAM_ID_HEADER, "Content-Disposition", "Retry-After"],
  };
}

/** Contexte d'une route : `signal` est annulé quand le client ferme la connexion (« Arrêter », fenêtre fermée). */
export interface RouteContext {
  signal: AbortSignal;
}

export function asyncRoute(fn: (req: Request, ctx: RouteContext) => Promise<RouteOutcome>): RequestHandler {
  return (req, res, next) => {
    const controller = new AbortController();
    // Connexion fermée avant la fin de la réponse : le modèle et la lecture du flux s'arrêtent.
    res.on("close", () => {
      if (!res.writableFinished) controller.abort();
    });
    fn(req, { signal: controller.signal })
      .then((outcome) => {
        if (outcome.stream !== undefined) {
          res.status(outcome.status);
          res.setHeader("Content-Type", "text/event-stream");
          res.setHeader("Cache-Control", "no-cache");
          res.setHeader("Connection", "keep-alive");
          const iterator = outcome.stream[Symbol.asyncIterator]();
          // Client parti : le flux est refermé tout de suite (son `finally` s'exécute), sans attendre la fin.
          const stop = () => void iterator.return?.()?.catch(() => undefined);
          controller.signal.addEventListener("abort", stop, { once: true });
          (async () => {
            try {
              for (let next = await iterator.next(); !next.done; next = await iterator.next()) {
                if (controller.signal.aborted) break;
                res.write(next.value);
              }
            } finally {
              // Sortie anticipée (client parti, même pendant la préparation, avant que la route rende le flux) :
              // le flux est refermé et son `finally` (audit « cancelled ») s'exécute. Jamais de return() avant le
              // premier next() : un générateur pas encore démarré se fermerait sans exécuter son `finally`.
              await iterator.return?.(undefined);
            }
          })()
            .catch((err: unknown) => {
              if (!controller.signal.aborted) process.stderr.write(`[stream] ${String(err)}\n`);
            })
            .finally(() => {
              controller.signal.removeEventListener("abort", stop);
              res.end();
            });
          return;
        }
        for (const [name, value] of Object.entries(outcome.headers ?? {})) res.setHeader(name, value);
        res.status(outcome.status).json(outcome.body);
      })
      .catch(next);
  };
}

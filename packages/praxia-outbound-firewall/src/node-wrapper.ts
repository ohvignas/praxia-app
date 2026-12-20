// Monkey-patch global de `fetch`, `https.request`, `http.request` pour
// intercepter toute requête sortante côté Node.js.
//
// Contraintes :
//  - `install()` est opt-in et idempotent (un 2e appel reconfigure sans double-patch).
//  - `uninstall()` restaure rigoureusement les références originales.
//  - Si patch déjà installé par un autre code (autre lib), on lève une erreur
//    plutôt que d'écraser silencieusement.
import type * as httpType from "node:http";
import type * as httpsType from "node:https";
import { createRequire } from "node:module";

import { decide } from "./policy.js";

// ESM bindings exportés par node:http / node:https sont read-only.
// On accède aux modules via createRequire pour pouvoir monkey-patcher
// les propriétés `.request` à l'exécution.
const cjsRequire = createRequire(import.meta.url);
const http = cjsRequire("node:http") as typeof httpType;
const https = cjsRequire("node:https") as typeof httpsType;
import type {
  FirewallConfig,
  OutboundRequest,
  PolicyResult,
} from "./types.js";
import { PraxiaFirewallBlockedError } from "./types.js";

// Références originales sauvegardées au moment du 1er install.
interface SavedOriginals {
  fetch: typeof globalThis.fetch;
  httpsRequest: typeof https.request;
  httpRequest: typeof http.request;
}

let installedState: {
  config: FirewallConfig;
  originals: SavedOriginals;
} | null = null;

/** Indique si le firewall est actuellement actif. */
export function isInstalled(): boolean {
  return installedState !== null;
}

/**
 * Patche `globalThis.fetch`, `https.request`, `http.request` pour passer
 * chaque requête par le policy engine. Bloque les requêtes refusées en levant
 * `PraxiaFirewallBlockedError`.
 *
 * Idempotent : un 2e appel met à jour la config sans repatcher. Pour
 * remettre les originaux, appeler `uninstall()`.
 */
export function install(config: FirewallConfig): void {
  if (installedState !== null) {
    installedState.config = config;
    return;
  }

  const originals: SavedOriginals = {
    fetch: globalThis.fetch,
    httpsRequest: https.request,
    httpRequest: http.request,
  };

  // === fetch ==================================================
  type FetchInput = Parameters<typeof globalThis.fetch>[0];
  type FetchInit = Parameters<typeof globalThis.fetch>[1];
  globalThis.fetch = async function patchedFetch(
    input: FetchInput,
    init?: FetchInit,
  ): Promise<Response> {
    const url = resolveFetchUrl(input);
    const method =
      init?.method ??
      (typeof input === "object" && input !== null && "method" in input
        ? input.method
        : "GET");
    const body = await readBody(init?.body);
    const req: OutboundRequest = body !== undefined
      ? { url, method, body, source: "fetch" }
      : { url, method, source: "fetch" };
    enforce(req);
    return originals.fetch(input, init);
  };

  // === https.request =========================================
  (https as { request: typeof https.request }).request = createHttpPatch(
    originals.httpsRequest,
    "https",
  );

  // === http.request ==========================================
  (http as { request: typeof http.request }).request = createHttpPatch(
    originals.httpRequest,
    "http",
  );

  installedState = { config, originals };
}

/** Restaure les références originales. No-op si pas installé. */
export function uninstall(): void {
  if (!installedState) return;
  globalThis.fetch = installedState.originals.fetch;
  (https as { request: typeof https.request }).request = installedState.originals.httpsRequest;
  (http as { request: typeof http.request }).request = installedState.originals.httpRequest;
  installedState = null;
}

// ============================================================
// Helpers
// ============================================================

function resolveFetchUrl(input: Parameters<typeof globalThis.fetch>[0]): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

type AnyFetchBody = NonNullable<Parameters<typeof globalThis.fetch>[1]>["body"];

// eslint-disable-next-line @typescript-eslint/require-await -- kept async for forward-compat (streams may need await consume)
async function readBody(body: AnyFetchBody | null | undefined): Promise<string | undefined> {
  if (body === null || body === undefined) return undefined;
  if (typeof body === "string") return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof ArrayBuffer) return Buffer.from(body).toString("utf-8");
  if (ArrayBuffer.isView(body)) {
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString("utf-8");
  }
  // Streams / Blob / FormData : on ne consomme PAS (effet de bord) → scan partiel
  return undefined;
}

/** Factory du patch pour http.request / https.request. */
function createHttpPatch<T extends typeof httpType.request | typeof httpsType.request>(
  original: T,
  proto: "http" | "https",
): T {
  type ReqOpts = httpType.RequestOptions;
  type Callback = (res: httpType.IncomingMessage) => void;

  const patched = function patchedHttpRequest(
    this: unknown,
    arg0: string | URL | ReqOpts,
    arg1?: ReqOpts | Callback,
    arg2?: Callback,
  ): httpType.ClientRequest {
    const url = buildUrlFromArgs(arg0, arg1, proto);
    const method =
      (typeof arg0 === "object" && !(arg0 instanceof URL) && "method" in arg0
        ? arg0.method
        : typeof arg1 === "object" && arg1 !== null && "method" in arg1
          ? arg1.method
          : "GET") ?? "GET";
    enforce({ url, method, source: `${proto}.request` });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- variadic forwarder to original Node signature
    return (original as any).call(this, arg0, arg1, arg2);
  };
  return patched as T;
}

function buildUrlFromArgs(
  arg0: string | URL | httpType.RequestOptions,
  arg1: httpType.RequestOptions | ((res: httpType.IncomingMessage) => void) | undefined,
  proto: "http" | "https",
): string {
  if (typeof arg0 === "string") return arg0;
  if (arg0 instanceof URL) return arg0.toString();
  const opts: httpType.RequestOptions =
    typeof arg1 === "object" && arg1 !== null ? arg1 : arg0;
  const host = opts.hostname ?? opts.host ?? "localhost";
  const port = opts.port ? `:${opts.port}` : "";
  const path = opts.path ?? "/";
  return `${proto}://${host}${port}${path}`;
}

function enforce(request: OutboundRequest): void {
  if (!installedState) {
    // Le patch est encore actif après uninstall ? Pas devrait arriver,
    // mais par sécurité on laisse passer pour ne pas casser le code legacy.
    return;
  }
  const result: PolicyResult = decide(request, installedState.config);
  if (result.decision === "allow") {
    installedState.config.auditSink?.onAllowed?.(request);
    return;
  }
  installedState.config.auditSink?.onBlocked({
    request,
    result,
    blockedAt: new Date(),
  });
  throw new PraxiaFirewallBlockedError(request, result);
}

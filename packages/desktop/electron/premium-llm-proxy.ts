/**
 * premium-llm-proxy — a LOCAL Ollama-compatible HTTP proxy hosted by the
 * Electron main process.
 *
 * Routing:
 *   - `POST /api/chat` with consent ON  → pseudonymize→portal (PortalProxyLlmClient).
 *   - EVERYTHING else (chat w/o consent, /api/embed, /api/tags, /api/pull,
 *     /api/delete, …)               → reverse-proxy to the REAL local Ollama.
 *
 * PRIVACY INVARIANTS:
 *   - Embeddings NEVER reach the portal — they fall into the pass-through branch.
 *   - Request bodies are NEVER logged.
 *   - The license key lives only inside PortalProxyLlmClient — never logged,
 *     never surfaced in an error response.
 */
import * as http from "node:http";

// PortalProxyLlmClient.chat returns an OllamaChatResponse — we only need the
// shape it accepts/returns at the routing boundary, so we keep it structural.
export interface PremiumLlmProxyDeps {
  /** A PortalProxyLlmClient — used only for consented premium chat. */
  client: { chat(input: { model: string; messages: readonly unknown[] }): Promise<unknown> };
  /** True when the user has opted into routing chat through the cloud portal. */
  consentEnabled: () => boolean;
  /** Base URL of the REAL local Ollama (e.g. "http://127.0.0.1:11434"). */
  localOllamaUrl: string;
  /** Override for pass-through fetch — defaults to globalThis.fetch. */
  fetchImpl?: typeof fetch;
}

export interface ProxyRequest {
  method: string;
  path: string;
  body: unknown;
}

export interface ProxyResponse {
  status: number;
  json: unknown;
}

/**
 * Pure routing function — the unit under test.
 *
 * Decides between premium cloud chat (consent ON + POST /api/chat) and a
 * transparent reverse-proxy to the local Ollama for every other case.
 */
export async function handlePremiumLlmRequest(
  req: ProxyRequest,
  deps: PremiumLlmProxyDeps,
): Promise<ProxyResponse> {
  // `req.path` may carry a query string (Node's `req.url`) and/or trailing
  // slashes. Normalize before routing so `/api/chat?x=1` still hits the portal.
  const normalizedPath = (req.path.split("?")[0] ?? "").replace(/\/+$/, "").toLowerCase();
  const isChat = req.method.toUpperCase() === "POST" && normalizedPath === "/api/chat";

  if (isChat && deps.consentEnabled()) {
    const body = (req.body ?? {}) as { model?: string; messages?: readonly unknown[] };
    try {
      const response = await deps.client.chat({
        model: body.model ?? "",
        messages: body.messages ?? [],
      });
      return { status: 200, json: response };
    } catch {
      // NEVER include the thrown message or any auth — privacy paramount.
      return { status: 502, json: { error: "premium_llm_upstream_error" } };
    }
  }

  // Everything else → reverse-proxy to the local Ollama.
  return passThroughToLocal(req, deps);
}

async function passThroughToLocal(
  req: ProxyRequest,
  deps: PremiumLlmProxyDeps,
): Promise<ProxyResponse> {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const url = deps.localOllamaUrl + req.path;
  const omitBody = req.method === "GET" || req.method === "DELETE";

  const init: RequestInit = {
    method: req.method,
    headers: { "content-type": "application/json" },
  };
  if (!omitBody) init.body = JSON.stringify(req.body);

  const res = await fetchImpl(url, init);

  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

export interface PremiumLlmProxyOptions extends PremiumLlmProxyDeps {}

/**
 * Thin HTTP server wrapper around `handlePremiumLlmRequest`.
 * Binds LOOPBACK ONLY on an ephemeral port. Never logs bodies/keys.
 */
export function createPremiumLlmProxy(
  opts: PremiumLlmProxyOptions,
): { start(): Promise<{ port: number }>; stop(): Promise<void> } {
  // Hard cap on request body size — mirrors the portal's vault/LLM 64MB limit.
  const MAX_BODY_BYTES = 64 * 1024 * 1024;
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let aborted = false;
    req.on("data", (chunk: Buffer) => {
      if (aborted) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        aborted = true;
        res.writeHead(413, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "payload_too_large" }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (aborted) return;
      void (async () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let body: unknown;
        if (raw.length > 0) {
          try {
            body = JSON.parse(raw);
          } catch {
            body = undefined;
          }
        }

        const proxyReq: ProxyRequest = {
          method: req.method ?? "GET",
          path: req.url ?? "/",
          body,
        };

        let result: ProxyResponse;
        try {
          result = await handlePremiumLlmRequest(proxyReq, opts);
        } catch {
          // Never leak internals — return a generic upstream error.
          result = { status: 502, json: { error: "premium_llm_upstream_error" } };
        }

        res.writeHead(result.status, { "content-type": "application/json" });
        res.end(JSON.stringify(result.json));
      })();
    });
  });

  return {
    start(): Promise<{ port: number }> {
      return new Promise((resolve) => {
        server.listen(0, "127.0.0.1", () => {
          const addr = server.address();
          const port = addr && typeof addr === "object" ? addr.port : 0;
          resolve({ port });
        });
      });
    },
    stop(): Promise<void> {
      return new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

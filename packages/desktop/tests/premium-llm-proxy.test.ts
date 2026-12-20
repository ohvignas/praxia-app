import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { PortalProxyLlmClient } from "../electron/portal-llm-client";
import { handlePremiumLlmRequest } from "../electron/premium-llm-proxy";
import { setGlinerDetector } from "@praxia/pii-detector";

// Le mode strict GLiNER est le défaut : un GLiNER présent qui ne trouve rien
// laisse les regex masquer, comme en production quand le modèle est chargé.
beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));

const PORTAL_URL = "https://portal.example.com";
const LICENSE_KEY = "test-license-key-1234";
const LOCAL_OLLAMA_URL = "http://127.0.0.1:11434";

/**
 * A portal fetch stub: captures the request (url, init), returns a minimal
 * OpenAI-style SSE stream so PortalProxyLlmClient resolves.
 */
function makePortalFetch(captured: Array<{ url: string; init?: RequestInit }>): typeof fetch {
  return (async (url, init): Promise<Response> => {
    captured.push({ url: String(url), init });
    const encoder = new TextEncoder();
    const lines = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: "bonjour" } }] })}\n\n`,
      `data: [DONE]\n\n`,
    ];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(lines.join("")));
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  }) as typeof fetch;
}

/** A local pass-through fetch stub returning a JSON body. */
function makeLocalFetch(json: unknown, status = 200) {
  return vi.fn(async (_url: string, _init?: RequestInit) => {
    return new Response(JSON.stringify(json), {
      status,
      headers: { "content-type": "application/json" },
    });
  });
}

describe("handlePremiumLlmRequest", () => {
  it("(a) consent ON + POST /api/chat → portal receives MASKED body, Bearer license, returns OllamaChatResponse", async () => {
    const portalCaptured: Array<{ url: string; init?: RequestInit }> = [];
    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: makePortalFetch(portalCaptured),
    });
    const localFetch = makeLocalFetch({ should: "not be called" });

    const res = await handlePremiumLlmRequest(
      {
        method: "POST",
        path: "/api/chat",
        body: { model: "praxia-cloud", messages: [{ role: "user", content: "Mon email est jean@x.fr." }] },
      },
      {
        client,
        consentEnabled: () => true,
        localOllamaUrl: LOCAL_OLLAMA_URL,
        fetchImpl: localFetch as unknown as typeof fetch,
      },
    );

    // Portal stub was called; local pass-through was NOT.
    expect(portalCaptured).toHaveLength(1);
    expect(localFetch).not.toHaveBeenCalled();

    // The captured portal body must NOT contain the raw PII.
    const portalBody = (portalCaptured[0].init?.body as string) ?? "";
    expect(portalBody).not.toContain("jean@x.fr");

    // The license key must live ONLY in the Authorization header — never the body.
    let capturedBody: unknown;
    try {
      capturedBody = JSON.parse(portalBody);
    } catch {
      capturedBody = portalBody;
    }
    expect(JSON.stringify(capturedBody)).not.toContain(LICENSE_KEY);

    // Authorization header is the Bearer license.
    const headers = (portalCaptured[0].init?.headers ?? {}) as Record<string, string>;
    expect(headers["Authorization"]).toBe(`Bearer ${LICENSE_KEY}`);

    // Response shape is the OllamaChatResponse.
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      message: { role: "assistant", content: "bonjour" },
      done: true,
    });
  });

  it("(a2) consent ON + POST /api/chat?stream=1 (query string) → STILL routes to portal", async () => {
    const portalCaptured: Array<{ url: string; init?: RequestInit }> = [];
    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: makePortalFetch(portalCaptured),
    });
    const localFetch = makeLocalFetch({ should: "not be called" });

    const res = await handlePremiumLlmRequest(
      {
        method: "POST",
        path: "/api/chat?stream=1",
        body: { model: "praxia-cloud", messages: [{ role: "user", content: "hi" }] },
      },
      {
        client,
        consentEnabled: () => true,
        localOllamaUrl: LOCAL_OLLAMA_URL,
        fetchImpl: localFetch as unknown as typeof fetch,
      },
    );

    // The query string must NOT cause a fall-through to LOCAL.
    expect(portalCaptured).toHaveLength(1);
    expect(localFetch).not.toHaveBeenCalled();
    expect(res.status).toBe(200);
  });

  it("(b) consent OFF + POST /api/chat → portal NOT called, local pass-through to /api/chat", async () => {
    const portalCaptured: Array<{ url: string; init?: RequestInit }> = [];
    const portalFetch = vi.fn(makePortalFetch(portalCaptured));
    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: portalFetch as unknown as typeof fetch,
    });
    const localFetch = makeLocalFetch({ message: { role: "assistant", content: "local" }, done: true });

    const res = await handlePremiumLlmRequest(
      {
        method: "POST",
        path: "/api/chat",
        body: { model: "gemma", messages: [{ role: "user", content: "hi" }] },
      },
      {
        client,
        consentEnabled: () => false,
        localOllamaUrl: LOCAL_OLLAMA_URL,
        fetchImpl: localFetch as unknown as typeof fetch,
      },
    );

    expect(portalFetch).not.toHaveBeenCalled();
    expect(localFetch).toHaveBeenCalledTimes(1);
    expect(localFetch.mock.calls[0][0]).toBe(`${LOCAL_OLLAMA_URL}/api/chat`);
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ message: { role: "assistant", content: "local" } });
  });

  it("(c) POST /api/embed with consent ON → embeddings stay LOCAL, portal NOT called", async () => {
    const portalCaptured: Array<{ url: string; init?: RequestInit }> = [];
    const portalFetch = vi.fn(makePortalFetch(portalCaptured));
    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: portalFetch as unknown as typeof fetch,
    });
    const localFetch = makeLocalFetch({ embeddings: [[0.1, 0.2]] });

    const res = await handlePremiumLlmRequest(
      {
        method: "POST",
        path: "/api/embed",
        body: { model: "bge-m3", input: "Mon email est jean@x.fr." },
      },
      {
        client,
        consentEnabled: () => true,
        localOllamaUrl: LOCAL_OLLAMA_URL,
        fetchImpl: localFetch as unknown as typeof fetch,
      },
    );

    // Embeddings must NEVER reach the portal — local only.
    expect(portalFetch).not.toHaveBeenCalled();
    expect(localFetch).toHaveBeenCalledTimes(1);
    expect(localFetch.mock.calls[0][0]).toBe(`${LOCAL_OLLAMA_URL}/api/embed`);
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ embeddings: [[0.1, 0.2]] });
  });

  it("(d) GET /api/tags → local pass-through, method GET, no body", async () => {
    const portalCaptured: Array<{ url: string; init?: RequestInit }> = [];
    const portalFetch = vi.fn(makePortalFetch(portalCaptured));
    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: portalFetch as unknown as typeof fetch,
    });
    const localFetch = makeLocalFetch({ models: [{ name: "gemma" }] });

    const res = await handlePremiumLlmRequest(
      { method: "GET", path: "/api/tags", body: undefined },
      {
        client,
        consentEnabled: () => true,
        localOllamaUrl: LOCAL_OLLAMA_URL,
        fetchImpl: localFetch as unknown as typeof fetch,
      },
    );

    expect(portalFetch).not.toHaveBeenCalled();
    expect(localFetch).toHaveBeenCalledTimes(1);
    expect(localFetch.mock.calls[0][0]).toBe(`${LOCAL_OLLAMA_URL}/api/tags`);
    const init = localFetch.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ models: [{ name: "gemma" }] });
  });

  it("(e) portal client throws → {status:502} and the error/key never leaks into json", async () => {
    const SECRET_MESSAGE = `boom with ${LICENSE_KEY}`;
    const client = {
      chat: async () => {
        throw new Error(SECRET_MESSAGE);
      },
    };
    const localFetch = makeLocalFetch({ should: "not be called" });

    const res = await handlePremiumLlmRequest(
      {
        method: "POST",
        path: "/api/chat",
        body: { model: "praxia-cloud", messages: [{ role: "user", content: "hi" }] },
      },
      {
        client,
        consentEnabled: () => true,
        localOllamaUrl: LOCAL_OLLAMA_URL,
        fetchImpl: localFetch as unknown as typeof fetch,
      },
    );

    expect(localFetch).not.toHaveBeenCalled();
    expect(res.status).toBe(502);
    expect(res.json).toEqual({ error: "premium_llm_upstream_error" });

    const serialized = JSON.stringify(res.json);
    expect(serialized).not.toContain(LICENSE_KEY);
    expect(serialized).not.toContain("boom");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// DIAGNOSTIC (comportement ACTUEL, pas le comportement voulu) — cf. rapport
// « adaptation au mode », point C6. L'assistant (AI SDK) appelle l'endpoint
// OpenAI-compatible `POST /v1/chat/completions` sur OLLAMA_BASE_URL + /v1 (= ce proxy).
// Le proxy n'intercepte que `POST /api/chat` : la conversation de l'assistant est
// donc relayée à l'Ollama LOCAL même avec le consentement Premium actif. Ce test
// verrouille ce constat ; il devra être inversé quand le routage Premium du chat
// sera corrigé (PR dédiée).
// ─────────────────────────────────────────────────────────────────────────────
// DIAGNOSTIC C6 : ces tests FIGENT le comportement actuel (bogue connu), ils ne le valident pas.
// À INVERSER quand C6 sera corrigé : /v1/chat/completions consenti devra partir au portail.
describe("DIAGNOSTIC C6 — le chat de l'assistant n'est pas routé vers Premium", () => {
  it("consentement actif + POST /v1/chat/completions → relayé à l'Ollama local, jamais au portail", async () => {
    const chat = vi.fn();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ choices: [] }), { status: 200 }));
    const res = await handlePremiumLlmRequest(
      { method: "POST", path: "/v1/chat/completions", body: { model: "gemma4-cloud", messages: [] } },
      { client: { chat }, consentEnabled: () => true, localOllamaUrl: "http://127.0.0.1:11434", fetchImpl },
    );
    expect(chat).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledWith("http://127.0.0.1:11434/v1/chat/completions", expect.anything());
    expect(res.status).toBe(200);
  });

  it("à l'inverse, POST /api/chat (tâches serveur : résumés, contextualisation, échéances…) part au portail", async () => {
    const chat = vi.fn(async () => ({ message: { role: "assistant", content: "ok" } }));
    const fetchImpl = vi.fn();
    await handlePremiumLlmRequest(
      { method: "POST", path: "/api/chat", body: { model: "x", messages: [] } },
      { client: { chat }, consentEnabled: () => true, localOllamaUrl: "http://127.0.0.1:11434", fetchImpl },
    );
    expect(chat).toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Masquage fermé par défaut : dans l'app empaquetée, GLiNER est TOUJOURS exigé
// pour l'envoi Premium, même si `PRAXIA_PREMIUM_REQUIRE_GLINER=0` est hérité.
// ─────────────────────────────────────────────────────────────────────────────
describe("premium proxy — GLiNER exigé dans l'app empaquetée", () => {
  const FLAG = "PRAXIA_PREMIUM_REQUIRE_GLINER";
  const original = process.env[FLAG];
  afterEach(() => {
    if (original === undefined) delete process.env[FLAG];
    else process.env[FLAG] = original;
  });

  async function sendWith(policy: { isPackaged: boolean; env: NodeJS.ProcessEnv }) {
    const { resolvePremiumRequireGliner } = await import("../electron/premium-gliner-policy");
    const warnings: string[] = [];
    const requireGliner = resolvePremiumRequireGliner({ ...policy, warn: (m) => warnings.push(m) });
    const portalFetch = vi.fn(makePortalFetch([]));
    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: portalFetch,
      ...(requireGliner === undefined ? {} : { requireGliner }),
    });
    const localFetch = vi.fn(async () => new Response("{}", { status: 200 }));
    const res = await handlePremiumLlmRequest(
      {
        method: "POST",
        path: "/api/chat",
        body: { model: "m", messages: [{ role: "user", content: "Maître Jean Dupont" }] },
      },
      {
        client,
        consentEnabled: () => true,
        localOllamaUrl: LOCAL_OLLAMA_URL,
        fetchImpl: localFetch as unknown as typeof fetch,
      },
    );
    return { res, portalFetch, localFetch, warnings };
  }

  it("production + PRAXIA_PREMIUM_REQUIRE_GLINER=0 + GLiNER indisponible ⇒ rien ne part, refus journalisé", async () => {
    setGlinerDetector(null);
    process.env[FLAG] = "0";
    const { res, portalFetch, localFetch, warnings } = await sendWith({ isPackaged: true, env: { [FLAG]: "0" } });
    expect(res.status).toBe(502);
    expect(portalFetch).not.toHaveBeenCalled();
    expect(localFetch).not.toHaveBeenCalled();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(FLAG);
    expect(warnings[0]).toMatch(/ignor/i);
  });

  it("production détectée aussi par PRAXIA_STRICT_CORS=1 ou NODE_ENV=production", async () => {
    setGlinerDetector(null);
    process.env[FLAG] = "0";
    for (const env of [
      { PRAXIA_STRICT_CORS: "1", [FLAG]: "0" },
      { NODE_ENV: "production", [FLAG]: "0" },
    ]) {
      const { res, portalFetch } = await sendWith({ isPackaged: false, env });
      expect(res.status).toBe(502);
      expect(portalFetch).not.toHaveBeenCalled();
    }
  });

  it("production sans la variable ⇒ GLiNER indisponible, rien ne part, aucun avertissement", async () => {
    setGlinerDetector(null);
    delete process.env[FLAG];
    const { res, portalFetch, warnings } = await sendWith({ isPackaged: true, env: {} });
    expect(res.status).toBe(502);
    expect(portalFetch).not.toHaveBeenCalled();
    expect(warnings).toEqual([]);
  });

  it("dev : comportement historique (=0 ⇒ repli regex, l'envoi part ; sans variable ⇒ strict)", async () => {
    setGlinerDetector(null);
    process.env[FLAG] = "0";
    const relaxed = await sendWith({ isPackaged: false, env: { [FLAG]: "0" } });
    expect(relaxed.res.status).toBe(200);
    expect(relaxed.portalFetch).toHaveBeenCalledTimes(1);
    expect(relaxed.warnings).toEqual([]);

    delete process.env[FLAG];
    const strict = await sendWith({ isPackaged: false, env: {} });
    expect(strict.res.status).toBe(502);
    expect(strict.portalFetch).not.toHaveBeenCalled();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenAiCompatLlmClient } from "../../src/llm/openai-compat-llm-client.js";
import { RoutingLlmClient } from "../../src/llm/routing-llm-client.js";
import type { ChatBackend } from "../../src/llm/chat-backend.js";
import type { ServerLlmClient } from "../../src/api/v1/openai/handler-context.js";
import { setGlinerDetector } from "@praxia/pii-detector";

// T12 : envoi en ligne / juridique en mode strict ⇒ un GLiNER (ici vide) doit être enregistré.
beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));


const FAKE_KEY = "sk-or-v1-FAKEFAKEFAKEFAKE0000abcd";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function sseResponse(lines: string[]): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      for (const l of lines) c.enqueue(enc.encode(l));
      c.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
}

describe("OpenAiCompatLlmClient", () => {
  it("chat : POST chat/completions avec clé, modèle du moteur et zéro-rétention ; réponse au format interne", async () => {
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) =>
      Promise.resolve(
        jsonResponse({
          choices: [{ message: { role: "assistant", content: "Synthèse." } }],
          usage: { prompt_tokens: 12, completion_tokens: 3 },
        }),
      ),
    );
    const client = new OpenAiCompatLlmClient({
      providerId: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: FAKE_KEY,
      modelId: "qwen/qwen3.8-27b",
      fetch: fetchMock,
    });
    const res = await client.chat({ model: "praxia-local", messages: [{ role: "user", content: "Résume." }] });
    expect(res.message.content).toBe("Synthèse.");
    expect(res.prompt_eval_count).toBe(12);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    const body = JSON.parse(init?.body as string) as { model: string; provider: { data_collection: string; zdr: boolean }; stream: boolean };
    expect(body.model).toBe("qwen/qwen3.8-27b");
    expect(body.provider.data_collection).toBe("deny");
    expect(body.provider.zdr).toBe(true);
    expect(body.stream).toBe(false);
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
    expect(headers.get("x-title")).toBe("Praxia");
  });

  it("chat : erreur HTTP → message sans la clé", async () => {
    const client = new OpenAiCompatLlmClient({
      providerId: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: FAKE_KEY,
      modelId: "qwen/qwen3.8-27b",
      fetch: () => Promise.resolve(jsonResponse({ error: { message: "No auth credentials found" } }, 401)),
    });
    const err = await client.chat({ model: "x", messages: [{ role: "user", content: "a" }] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String((err as Error).message)).toContain("401");
    expect(String((err as Error).message)).not.toContain(FAKE_KEY);
    expect((err as { statusCode?: number }).statusCode).toBe(401);
  });

  it("chatStream : relit les deltas SSE", async () => {
    const client = new OpenAiCompatLlmClient({
      providerId: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: FAKE_KEY,
      modelId: "qwen/qwen3.8-27b",
      fetch: () =>
        Promise.resolve(
          sseResponse([
            ": OPENROUTER PROCESSING\n\n",
            'data: {"choices":[{"delta":{"content":"Bon"}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"jour"}}]}\n\ndata: [DONE]\n\n',
          ]),
        ),
    });
    const out: string[] = [];
    for await (const d of client.chatStream({ model: "x", messages: [{ role: "user", content: "a" }] })) out.push(d);
    expect(out.join("")).toBe("Bonjour");
  });

  it("« Arrêter » : le signal d'annulation va jusqu'au fetch du modèle en ligne (pseudonymisation et délai compris)", async () => {
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) =>
      Promise.resolve(sseResponse(['data: {"choices":[{"delta":{"content":"a"}}]}\n\ndata: [DONE]\n\n'])),
    );
    const client = new OpenAiCompatLlmClient({ providerId: "openrouter", baseUrl: "https://openrouter.ai/api/v1", apiKey: FAKE_KEY, modelId: "m", fetch: fetchMock });
    const controller = new AbortController();
    for await (const _ of client.chatStream({ model: "x", messages: [{ role: "user", content: "a" }], signal: controller.signal })) void _;
    const signal = fetchMock.mock.calls[0]?.[1]?.signal;
    expect(signal).toBeDefined();
    expect(signal!.aborted).toBe(false);
    controller.abort();
    expect(signal!.aborted).toBe(true);
  });

  it("lecture interrompue : la réponse du modèle en ligne est fermée", async () => {
    let cancelled = false;
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        c.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"mot "}}]}\n\n'));
      },
      cancel() {
        cancelled = true;
      },
    });
    const client = new OpenAiCompatLlmClient({
      providerId: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: FAKE_KEY,
      modelId: "m",
      fetch: () => Promise.resolve(new Response(body, { status: 200 })),
    });
    const it = client.chatStream({ model: "x", messages: [{ role: "user", content: "a" }] });
    await it.next();
    await it.return(undefined as never);
    expect(cancelled).toBe(true);
  });

  it("chatStream : finish_reason « length » → valeur de retour { finishReason: \"length\" }", async () => {
    const client = new OpenAiCompatLlmClient({
      providerId: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: FAKE_KEY,
      modelId: "qwen/qwen3.8-27b",
      fetch: () =>
        Promise.resolve(
          sseResponse([
            'data: {"choices":[{"delta":{"content":"En conséquence, il"},"finish_reason":null}]}\n\n',
            'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n',
          ]),
        ),
    });
    const it = client.chatStream({ model: "x", messages: [{ role: "user", content: "a" }] })[Symbol.asyncIterator]();
    let end: unknown;
    for (;;) {
      const r = await it.next();
      if (r.done) {
        end = r.value;
        break;
      }
    }
    expect(end).toEqual({ finishReason: "length" });
  });

  async function streamEnd(events: string[]): Promise<unknown> {
    const client = new OpenAiCompatLlmClient({
      providerId: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: FAKE_KEY,
      modelId: "qwen/qwen3.8-27b",
      fetch: () => Promise.resolve(sseResponse(events)),
    });
    const it = client.chatStream({ model: "x", messages: [{ role: "user", content: "a" }] })[Symbol.asyncIterator]();
    for (;;) {
      const r = await it.next();
      if (r.done) return r.value;
    }
  }
  const ev = (finish: string | null) => `data: ${JSON.stringify({ choices: [{ delta: { content: "x" }, finish_reason: finish }] })}\n\n`;

  it("chatStream : seul « stop » vaut une fin normale", async () => {
    await expect(streamEnd([ev(null), ev("stop"), "data: [DONE]\n\n"])).resolves.toEqual({ finishReason: "stop" });
  });

  it("chatStream : « content_filter » est rapporté tel quel, jamais pris pour « stop »", async () => {
    await expect(streamEnd([ev(null), ev("content_filter"), "data: [DONE]\n\n"])).resolves.toEqual({ finishReason: "content_filter" });
  });

  it("chatStream : motif « error » ou inconnu → { finishReason: \"error\" }", async () => {
    await expect(streamEnd([ev(null), ev("error"), "data: [DONE]\n\n"])).resolves.toEqual({ finishReason: "error", rawReason: "error" });
    await expect(streamEnd([ev(null), ev("tool_calls"), "data: [DONE]\n\n"])).resolves.toEqual({ finishReason: "error", rawReason: "tool_calls" });
  });

  it("chatStream : [DONE] sans aucun motif (fournisseur OpenAI-compatible) → fin normale, [DONE] étant la fin explicite", async () => {
    await expect(streamEnd([ev(null), "data: [DONE]\n\n"])).resolves.toEqual({ finishReason: "stop" });
  });

  it("chatStream : « tool_calls » sur cette route (aucun outil envoyé) → { finishReason: \"error\" }, même suivi de [DONE]", async () => {
    await expect(streamEnd([ev(null), ev("tool_calls"), "data: [DONE]\n\n"])).resolves.toEqual({ finishReason: "error", rawReason: "tool_calls" });
  });

  it("chatStream : « data: [DONE] » final sans saut de ligne → fin normale", async () => {
    await expect(streamEnd([ev(null), "data: [DONE]"])).resolves.toEqual({ finishReason: "stop" });
  });

  it("chatStream : dernier fragment « stop » sans saut de ligne → texte rendu et fin normale", async () => {
    const client = new OpenAiCompatLlmClient({
      providerId: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: FAKE_KEY,
      modelId: "qwen/qwen3.8-27b",
      fetch: () => Promise.resolve(sseResponse([ev(null), `data: ${JSON.stringify({ choices: [{ delta: { content: "fin." }, finish_reason: "stop" }] })}`])),
    });
    const it = client.chatStream({ model: "x", messages: [{ role: "user", content: "a" }] })[Symbol.asyncIterator]();
    const out: string[] = [];
    let end: unknown;
    for (;;) {
      const r = await it.next();
      if (r.done) {
        end = r.value;
        break;
      }
      out.push(r.value);
    }
    expect(out.join("")).toBe("xfin.");
    expect(end).toEqual({ finishReason: "stop" });
  });

  it("chatStream : flux fermé sans [DONE] ni motif → { finishReason: \"error\" }", async () => {
    await expect(streamEnd([ev(null)])).resolves.toEqual({ finishReason: "error", rawReason: "absent" });
  });
});

describe("RoutingLlmClient", () => {
  function fakeLocal(): ServerLlmClient & { chat: ReturnType<typeof vi.fn>; embed: ReturnType<typeof vi.fn> } {
    return {
      chat: vi.fn(() => Promise.resolve({ message: { role: "assistant" as const, content: "local" }, done: true })),
      embed: vi.fn(() => Promise.resolve({ embedding: [1, 2] })),
      listModels: vi.fn(() => Promise.resolve([{ name: "bge-m3" }])),
    };
  }

  it("local : délègue le chat à Ollama", async () => {
    const local = fakeLocal();
    const backend: ChatBackend = { kind: "local", baseUrl: "http://127.0.0.1:11434/v1", modelId: "gemma4:e4b", numCtx: 8192 };
    const client = new RoutingLlmClient({ local, resolve: () => backend });
    const r = await client.chat({ model: "praxia-local", messages: [{ role: "user", content: "a" }] });
    expect(r.message.content).toBe("local");
    expect(client.contextWindow()).toBe(8192);
  });

  it("en ligne : le chat part vers le moteur en ligne, les embeddings restent locaux", async () => {
    const local = fakeLocal();
    const online = { chat: vi.fn(() => Promise.resolve({ message: { role: "assistant" as const, content: "en ligne" }, done: true })) };
    const backend: ChatBackend = {
      kind: "online",
      providerId: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: FAKE_KEY,
      modelId: "qwen/qwen3.8-27b",
      numCtx: 65536,
      source: "settings",
    };
    const client = new RoutingLlmClient({
      local,
      resolve: () => backend,
      makeOnline: () => online as unknown as OpenAiCompatLlmClient,
    });
    const r = await client.chat({ model: "praxia-local", messages: [{ role: "user", content: "a" }] });
    expect(r.message.content).toBe("en ligne");
    expect(local.chat).not.toHaveBeenCalled();
    await client.embed({ model: "bge-m3", input: "texte" });
    expect(local.embed).toHaveBeenCalled();
    expect(client.contextWindow()).toBe(65536);
  });
  it("local sans flux : la réponse complète d'Ollama est rendue en un morceau, avec une fin « stop »", async () => {
    const local = fakeLocal();
    const backend: ChatBackend = { kind: "local", baseUrl: "http://127.0.0.1:11434/v1", modelId: "gemma4:e4b", numCtx: 8192 };
    const client = new RoutingLlmClient({ local, resolve: () => backend });
    const it = client.chatStream({ model: "praxia-local", messages: [{ role: "user", content: "a" }] })[Symbol.asyncIterator]();
    const first = await it.next();
    expect(first).toEqual({ done: false, value: "local" });
    expect(await it.next()).toEqual({ done: true, value: { finishReason: "stop" } });
  });

  it("routingDecision suit le moteur résolu (audit)", () => {
    const local = fakeLocal();
    let kind: "local" | "online" = "local";
    const client = new RoutingLlmClient({
      local,
      resolve: () =>
        kind === "online"
          ? { kind: "online", providerId: "openrouter", baseUrl: "https://openrouter.ai/api/v1", apiKey: FAKE_KEY, modelId: "qwen/qwen3.8-27b", numCtx: 65536, source: "settings" }
          : { kind: "local", baseUrl: "http://127.0.0.1:11434/v1", modelId: "gemma4:e4b", numCtx: 8192 },
    });
    expect(client.routingDecision()).toBe("local");
    kind = "online";
    expect(client.routingDecision()).toBe("online");
  });

  it("en ligne : une requête avec image reste locale (modèle de vision local)", async () => {
    const local = fakeLocal();
    const online = { chat: vi.fn(() => Promise.reject(new Error("interdit"))) };
    const client = new RoutingLlmClient({
      local,
      resolve: () => ({ kind: "online", providerId: "openrouter", baseUrl: "https://openrouter.ai/api/v1", apiKey: FAKE_KEY, modelId: "qwen/qwen3.8-27b", numCtx: 65536, source: "settings" }),
      makeOnline: () => online as unknown as OpenAiCompatLlmClient,
    });
    const r = await client.chat({ model: "llava:7b", messages: [{ role: "user", content: "Décris.", images: ["AAAA"] }] });
    expect(r.message.content).toBe("local");
    expect(online.chat).not.toHaveBeenCalled();
  });
});

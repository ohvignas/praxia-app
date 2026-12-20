import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ONLINE_REQUEST_TIMEOUT_MS, resolveChatBackend } from "../../src/llm/chat-backend.js";
import { OpenAiCompatLlmClient } from "../../src/llm/openai-compat-llm-client.js";
import { classifyAgentError } from "../../src/api/v1/praxia/agent/agent-error.js";
import { OPENROUTER_BASE_URL } from "../../src/llm/openrouter.js";
import type { AiModelSettings, AiModelSettingsStoreApi } from "../../src/persistence/ai-model-settings-store.js";
import { setGlinerDetector } from "@praxia/pii-detector";

// T12 : envoi en ligne / juridique en mode strict ⇒ un GLiNER (ici vide) doit être enregistré.
beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));


const FAKE_KEY = "sk-or-v1-FAKEFAKEFAKEFAKE0000abcd";

function storeWith(s: AiModelSettings | null): AiModelSettingsStoreApi {
  return {
    get: () => s,
    set: () => {
      throw new Error("not used");
    },
  };
}

const online = (over: Partial<AiModelSettings> = {}): AiModelSettings => ({
  mode: "online",
  provider: "openrouter",
  modelId: "qwen/qwen3.8-27b",
  apiKey: FAKE_KEY,
  consentAt: "2026-11-14T10:00:00.000Z",
  consentVersion: 2,
  acks: ["understood", "openrouter_zdr_only"],
  updatedAt: "2026-11-14T10:00:00.000Z",
  ...over,
});

describe("resolveChatBackend", () => {
  it("local par défaut : Ollama dérivé de OLLAMA_BASE_URL, modèle de chat local", () => {
    const b = resolveChatBackend({
      cabinet_id: "cab-1",
      env: { OLLAMA_BASE_URL: "http://127.0.0.1:11435", OLLAMA_CHAT_MODEL: "gemma4:e4b" },
      store: storeWith(null),
    });
    expect(b).toMatchObject({ kind: "local", baseUrl: "http://127.0.0.1:11435/v1", modelId: "gemma4:e4b" });
  });

  it("local quand le cabinet a choisi le mode local, même si l'env dev pointe en ligne", () => {
    const b = resolveChatBackend({
      cabinet_id: "cab-1",
      env: {
        PRAXIA_AGENT_BASE_URL: "https://openrouter.ai/api/v1",
        PRAXIA_AGENT_API_KEY: FAKE_KEY,
        PRAXIA_AGENT_MODEL: "qwen/qwen3.8-27b",
        OLLAMA_CHAT_MODEL: "gemma4:e2b",
      },
      store: storeWith(online({ mode: "local" })),
    });
    expect(b.kind).toBe("local");
    expect(b.baseUrl).toBe("http://127.0.0.1:11434/v1");
    expect(b.modelId).toBe("gemma4:e2b");
  });

  it.each([null, 1])("I-1 : consentement de version %s (texte antérieur) → local", (consentVersion) => {
    const b = resolveChatBackend({ cabinet_id: "cab-1", env: {}, store: storeWith(online({ consentVersion })) });
    expect(b.kind).toBe("local");
  });

  it("en ligne depuis le réglage : hôte OpenRouter figé, clé et modèle du cabinet", () => {
    const b = resolveChatBackend({ cabinet_id: "cab-1", env: {}, store: storeWith(online()) });
    expect(b).toMatchObject({
      kind: "online",
      providerId: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: FAKE_KEY,
      modelId: "qwen/qwen3.8-27b",
      numCtx: 65536,
    });
  });

  it("en ligne : un modèle hors liste blanche ne part pas (fail-closed : moteur local, aucun modèle de remplacement)", () => {
    const b = resolveChatBackend({
      cabinet_id: "cab-1",
      env: {},
      store: storeWith(online({ modelId: "evil/model" })),
    });
    expect(b.kind).toBe("local");
  });

  it("en ligne : PRAXIA_AGENT_NUM_CTX réduit le contexte, et est ramené à la fenêtre connue du modèle", () => {
    const numCtx = (value: string) =>
      resolveChatBackend({ cabinet_id: "cab-1", env: { PRAXIA_AGENT_NUM_CTX: value }, store: storeWith(online()) }).numCtx;
    expect(numCtx("32768")).toBe(32_768);
    expect(numCtx("131072")).toBe(65_536);
  });

  it("repli env (dev) : aucun réglage en base + PRAXIA_AGENT_BASE_URL et PRAXIA_AGENT_API_KEY", () => {
    const b = resolveChatBackend({
      cabinet_id: "cab-1",
      env: {
        PRAXIA_AGENT_BASE_URL: "https://openrouter.ai/api/v1",
        PRAXIA_AGENT_API_KEY: FAKE_KEY,
        PRAXIA_AGENT_MODEL: "qwen/qwen3.8-27b",
      },
      store: storeWith(null),
    });
    expect(b).toMatchObject({ kind: "online", apiKey: FAKE_KEY, modelId: "qwen/qwen3.8-27b", source: "env" });
  });

  it("clé env vide : reste local (pas de chaîne vide prise pour une clé)", () => {
    const b = resolveChatBackend({
      cabinet_id: "cab-1",
      env: { PRAXIA_AGENT_BASE_URL: "", PRAXIA_AGENT_API_KEY: "  ", PRAXIA_AGENT_MODEL: "" },
      store: storeWith(null),
    });
    expect(b.kind).toBe("local");
    expect(b.baseUrl).toBe("http://127.0.0.1:11434/v1");
  });

  it("sans store (base non montée) : repli env puis local", () => {
    expect(resolveChatBackend({ cabinet_id: "cab-1", env: {}, store: null }).kind).toBe("local");
  });

  it("en ligne mais clé effacée : jamais de requête en ligne sans clé → local", () => {
    const b = resolveChatBackend({ cabinet_id: "cab-1", env: {}, store: storeWith(online({ apiKey: null })) });
    expect(b.kind).toBe("local");
  });
  it("app packagée (PRAXIA_STRICT_CORS=1) : le repli env ne bascule jamais en ligne", () => {
    const b = resolveChatBackend({
      cabinet_id: "cab-1",
      env: {
        PRAXIA_STRICT_CORS: "1",
        PRAXIA_AGENT_BASE_URL: "https://openrouter.ai/api/v1",
        PRAXIA_AGENT_API_KEY: FAKE_KEY,
        PRAXIA_AGENT_MODEL: "qwen/qwen3.8-27b",
      },
      store: storeWith(null),
    });
    expect(b.kind).toBe("local");
    expect(b.baseUrl).toBe("http://127.0.0.1:11434/v1");
  });
});

describe("délai du client en ligne", () => {
  afterEach(() => vi.useRealTimers());

  it("le client en ligne abandonne après ONLINE_REQUEST_TIMEOUT_MS", async () => {
    vi.useFakeTimers();
    expect(ONLINE_REQUEST_TIMEOUT_MS).toBe(120_000);
    // Fournisseur muet : ne répond jamais, ne réagit qu'à l'abandon de la requête.
    const silentFetch = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("abort", { cause: init.signal?.reason })));
      });
    const client = new OpenAiCompatLlmClient({
      providerId: "openrouter",
      baseUrl: OPENROUTER_BASE_URL,
      apiKey: FAKE_KEY,
      modelId: "qwen/qwen3.8-27b",
      fetch: silentFetch,
    });
    const pending = client.chat({ model: "m", messages: [{ role: "user", content: "Bonjour" }] });
    const outcome = pending.then(
      () => null,
      (e: unknown) => e,
    );
    await vi.advanceTimersByTimeAsync(ONLINE_REQUEST_TIMEOUT_MS - 1);
    let settled = false;
    void outcome.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const err = await outcome;
    expect(err).toBeInstanceOf(Error);
    expect(classifyAgentError(err, { online: true })).toBe("online_unreachable");
  });
});

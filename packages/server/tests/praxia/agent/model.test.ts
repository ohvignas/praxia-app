import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentBaseUrlFromOllama, createAgentModel } from "../../../src/api/v1/praxia/agent/model";
import { setGlinerDetector } from "@praxia/pii-detector";

// T12 : envoi en ligne / juridique en mode strict ⇒ un GLiNER (ici vide) doit être enregistré.
beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));


describe("createAgentModel", () => {
  it("construit un modèle pointant sur l'endpoint OpenAI-compatible local", () => {
    const model = createAgentModel({
      kind: "local",
      baseUrl: "http://127.0.0.1:11434/v1",
      modelId: "gemma4:e4b",
    });
    expect(model.modelId).toBe("gemma4:e4b");
    expect(model.provider).toContain("praxia-local");
  });
});

describe("agentBaseUrlFromOllama", () => {
  it("retourne undefined si vide/absent", () => {
    expect(agentBaseUrlFromOllama(undefined)).toBeUndefined();
    expect(agentBaseUrlFromOllama("")).toBeUndefined();
    expect(agentBaseUrlFromOllama("   ")).toBeUndefined();
  });

  it("ajoute /v1 au port bindé par le desktop (Ollama natif sans /v1)", () => {
    // Cas du bug : le desktop binde 11435 (11434 occupé) → l'agent doit suivre 11435.
    expect(agentBaseUrlFromOllama("http://127.0.0.1:11435")).toBe("http://127.0.0.1:11435/v1");
    expect(agentBaseUrlFromOllama("http://127.0.0.1:11434")).toBe("http://127.0.0.1:11434/v1");
  });

  it("tolère un slash final", () => {
    expect(agentBaseUrlFromOllama("http://127.0.0.1:11435/")).toBe("http://127.0.0.1:11435/v1");
  });

  it("est idempotent sur /v1 (endpoint premium déjà suffixé non doublé)", () => {
    expect(agentBaseUrlFromOllama("https://premium.example/v1")).toBe("https://premium.example/v1");
    expect(agentBaseUrlFromOllama("https://premium.example/v1/")).toBe("https://premium.example/v1");
  });
});

describe("createAgentModel — mode en ligne (OpenRouter)", () => {
  const FAKE_KEY = "sk-or-v1-FAKEFAKEFAKEFAKE0000abcd";

  function okFetch(calls: Array<{ url: string; init: RequestInit | undefined }>) {
    return (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
      calls.push({ url: url instanceof Request ? url.url : url.toString(), init });
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: "gen-1",
            object: "chat.completion",
            created: 0,
            model: "qwen/qwen3.8-27b",
            choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    };
  }

  it("envoie la clé, des en-têtes génériques et la demande de zéro-rétention", async () => {
    const { generateText } = await import("ai");
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const model = createAgentModel({
      kind: "online",
      providerId: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      modelId: "qwen/qwen3.8-27b",
      apiKey: FAKE_KEY,
      fetch: okFetch(calls),
    });
    await generateText({ model, prompt: "Bonjour" });
    expect(calls[0]?.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    const body = JSON.parse(calls[0]?.init?.body as string) as { provider?: { data_collection?: string; zdr?: boolean } };
    expect(body.provider?.data_collection).toBe("deny");
    expect(body.provider?.zdr).toBe(true);
    const headers = new Headers(calls[0]?.init?.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
    expect(headers.get("x-title")).toBe("Praxia");
  });

  it("n'ajoute pas le champ OpenRouter vers Ollama local", async () => {
    const { generateText } = await import("ai");
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const model = createAgentModel({ kind: "local", baseUrl: "http://127.0.0.1:11434/v1", modelId: "gemma4:e4b", fetch: okFetch(calls) });
    await generateText({ model, prompt: "Bonjour" });
    const body = JSON.parse(calls[0]?.init?.body as string) as { provider?: unknown };
    expect(body.provider).toBeUndefined();
  });
});

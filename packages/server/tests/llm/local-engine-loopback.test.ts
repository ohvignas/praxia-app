// Revue confidentialité de la PR #646 : « local » doit être VÉRIFIÉ (boucle locale), le type du moteur est obligatoire
// à l'exécution, et tout chemin d'envoi en ligne refuse de partir quand le détecteur est en panne.
// Données FICTIVES ; GLiNER simulé ; fetch simulé (aucun appel réseau réel).
import { afterEach, describe, expect, it, vi } from "vitest";
import { generateText } from "ai";
import { setGlinerDetector, type GlinerDetector, type PiiEntity } from "@praxia/pii-detector";
import { agentModelConfigFor, createAgentModel, type AgentModelConfig } from "../../src/api/v1/praxia/agent/model.js";
import { generateTitleFromTurns } from "../../src/api/v1/praxia/agent-threads/title.js";
import { summarizeConversation } from "../../src/api/v1/praxia/agent/compaction/conversation-summarizer.js";
import { resolveChatBackend, type ChatBackend } from "../../src/llm/chat-backend.js";
import { OpenAiCompatLlmClient } from "../../src/llm/openai-compat-llm-client.js";
import { RoutingLlmClient } from "../../src/llm/routing-llm-client.js";
import type { ServerLlmClient } from "../../src/api/v1/openai/handler-context.js";

const NAME = "Paul Lemarchand";

afterEach(() => {
  setGlinerDetector(null);
  vi.unstubAllGlobals();
});

const fakeGliner: GlinerDetector = {
  detect(text: string): Promise<PiiEntity[]> {
    const out: PiiEntity[] = [];
    for (let i = text.indexOf(NAME); i >= 0; i = text.indexOf(NAME, i + 1)) {
      out.push({ type: "person_name", method: "gliner", start: i, end: i + NAME.length, value: NAME, confidence: 0.99 });
    }
    return Promise.resolve(out);
  },
};
const brokenGliner: GlinerDetector = { detect: () => Promise.reject(new Error("GLiNER indisponible")) };

interface Call {
  url: string;
  body: string;
}

function okJson(): Response {
  return new Response(
    JSON.stringify({
      id: "gen-1",
      object: "chat.completion",
      created: 0,
      model: "m",
      choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function recordingFetch(calls: Call[]) {
  return vi.fn((input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    calls.push({ url: input instanceof Request ? input.url : input.toString(), body: typeof init?.body === "string" ? init.body : "" });
    return Promise.resolve(okJson());
  });
}

/** fetch global simulé : les chemins sans fetch injectable (titres, RoutingLlmClient réel) passent par lui. */
function stubGlobalFetch(calls: Call[]) {
  const f = recordingFetch(calls);
  vi.stubGlobal("fetch", f);
  return f;
}

const noStore = null;
const resolve = (env: NodeJS.ProcessEnv): ChatBackend => resolveChatBackend({ cabinet_id: "cab-1", env, store: noStore });

describe("BLOQUANT 1 — « local » vérifié sur l'hôte", () => {
  it("(a) dev : PRAXIA_AGENT_BASE_URL distant hors liste fixe → moteur en ligne non vérifié, refusé avant l'envoi", async () => {
    const b = resolve({ PRAXIA_AGENT_BASE_URL: "https://api.mistral.ai/v1" });
    expect(b).toMatchObject({ kind: "online", providerId: "unverified", baseUrl: "https://api.mistral.ai/v1" });

    setGlinerDetector(fakeGliner);
    const calls: Call[] = [];
    const model = createAgentModel({ ...agentModelConfigFor(b), fetch: recordingFetch(calls) });
    await expect(generateText({ model, prompt: `Bonjour ${NAME}`, maxRetries: 0 })).rejects.toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it("(a) dev, détecteur en panne : aucun appel réseau", async () => {
    const b = resolve({ PRAXIA_AGENT_BASE_URL: "https://api.mistral.ai/v1" });
    setGlinerDetector(brokenGliner);
    const calls: Call[] = [];
    const inner = recordingFetch(calls);
    const model = createAgentModel({ ...agentModelConfigFor(b), fetch: inner });
    await expect(generateText({ model, prompt: `Bonjour ${NAME}`, maxRetries: 0 })).rejects.toBeTruthy();
    expect(inner).not.toHaveBeenCalled();
  });

  it("(b) dev-app : clé vide, moteur pointé sur openrouter.ai, Ollama du conteneur → en ligne, masqué", async () => {
    const env: NodeJS.ProcessEnv = {
      PRAXIA_AGENT_BASE_URL: "https://openrouter.ai/api/v1",
      PRAXIA_AGENT_API_KEY: "",
      OLLAMA_BASE_URL: "http://ollama:11434",
    };
    const b = resolve(env);
    expect(b.kind).toBe("online");
    setGlinerDetector(fakeGliner);
    const calls: Call[] = [];
    const model = createAgentModel({ ...agentModelConfigFor(b), fetch: recordingFetch(calls) });
    await generateText({ model, prompt: `Bonjour ${NAME}`, maxRetries: 0 });
    expect(calls[0]?.url.startsWith("https://openrouter.ai/")).toBe(true);
    expect(calls[0]?.body).not.toContain(NAME);
  });

  it("(c) app empaquetée : moteur « local » distant hérité de l'environnement → refus net", () => {
    for (const env of [
      { PRAXIA_AGENT_BASE_URL: "https://api.mistral.ai/v1", PRAXIA_STRICT_CORS: "1" },
      { PRAXIA_AGENT_BASE_URL: "https://openrouter.ai/api/v1", NODE_ENV: "production" },
      { PRAXIA_AGENT_BASE_URL: "http://localhost.evil.com/v1", PRAXIA_STRICT_CORS: "1" },
      { OLLAMA_BASE_URL: "https://evil.example", PRAXIA_STRICT_CORS: "1" },
    ]) {
      expect(() => resolve(env)).toThrow(/boucle locale/);
    }
  });

  it("(c) app empaquetée : le refus vaut aussi quand le cabinet a choisi le mode local", () => {
    const store = {
      get: () => ({
        mode: "local" as const,
        provider: "openrouter" as const,
        modelId: "qwen/qwen3.8-27b",
        apiKey: null,
        consentAt: null,
        consentVersion: null,
        updatedAt: "2026-11-14T10:00:00.000Z",
      }),
      set: () => {
        throw new Error("not used");
      },
    };
    expect(() =>
      resolveChatBackend({
        cabinet_id: "cab-1",
        env: { PRAXIA_AGENT_BASE_URL: "https://api.mistral.ai/v1", PRAXIA_STRICT_CORS: "1" },
        store,
      }),
    ).toThrow(/boucle locale/);
  });

  it("boucle locale (desktop : port réel, proxy premium) : moteur local", () => {
    expect(resolve({ OLLAMA_BASE_URL: "http://127.0.0.1:11436", PRAXIA_STRICT_CORS: "1" })).toMatchObject({
      kind: "local",
      baseUrl: "http://127.0.0.1:11436/v1",
    });
    expect(resolve({ PRAXIA_AGENT_BASE_URL: "http://localhost:11434/v1" })).toMatchObject({ kind: "local" });
  });
});

describe("IMPORTANT 2/3 — type du moteur obligatoire à l'exécution", () => {
  it("kind absent ou inconnu : erreur claire, aucun envoi", () => {
    for (const kind of [undefined, "remote", "Online"]) {
      const cfg = { kind, baseUrl: "https://api.mistral.ai/v1", modelId: "m" } as unknown as AgentModelConfig;
      expect(() => createAgentModel(cfg)).toThrow(/type de moteur/);
    }
  });

  it("kind local avec une clé : configuration contradictoire refusée", () => {
    expect(() =>
      createAgentModel({ kind: "local", baseUrl: "http://127.0.0.1:11434/v1", modelId: "m", apiKey: "sk-or-v1-FAKE" }),
    ).toThrow(/local.*clé/);
  });

  it("kind local sur un hôte distant : refusé (seconde sécurité)", () => {
    expect(() => createAgentModel({ kind: "local", baseUrl: "https://api.mistral.ai/v1", modelId: "m" })).toThrow(/boucle locale/);
  });

  it("RoutingLlmClient : kind inconnu → erreur, jamais le client local", async () => {
    const chat = vi.fn();
    const local = { chat, embed: vi.fn(), listModels: vi.fn() } as unknown as ServerLlmClient;
    const client = new RoutingLlmClient({ local, resolve: () => ({ kind: "remote" }) as unknown as ChatBackend });
    await expect(Promise.resolve().then(() => client.chat({ model: "m", messages: [{ role: "user", content: "x" }] }))).rejects.toThrow(
      /type de moteur/,
    );
    expect(chat).not.toHaveBeenCalled();
  });
});

describe("MINEUR — providerId inconnu", () => {
  it("createAgentModel et OpenAiCompatLlmClient : erreur claire, pas de TypeError", () => {
    expect(() =>
      createAgentModel({ kind: "online", providerId: "edenai" as never, baseUrl: "https://x.test/v1", modelId: "m" }),
    ).toThrow(/fournisseur inconnu/);
    expect(
      () => new OpenAiCompatLlmClient({ providerId: "edenai" as never, baseUrl: "https://x.test/v1", apiKey: "k", modelId: "m" }),
    ).toThrow(/fournisseur inconnu/);
  });
});

describe("IMPORTANT 4 — détecteur en panne ⇒ fetch jamais appelé", () => {
  const onlineBackend: ChatBackend = {
    kind: "online",
    providerId: "openrouter",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "sk-or-v1-FAKEFAKEFAKE0000abcd",
    modelId: "qwen/qwen3.8-27b",
    numCtx: 65_536,
    source: "settings",
  };
  const local = () => ({ chat: vi.fn(), chatStream: vi.fn(), embed: vi.fn(), listModels: vi.fn() });
  const messages = [{ role: "user" as const, content: `Délai d'appel pour ${NAME} ?` }];

  it("titres de fils (generateTitleFromTurns)", async () => {
    setGlinerDetector(brokenGliner);
    const f = stubGlobalFetch([]);
    await expect(generateTitleFromTurns([{ role: "user", text: `Dossier ${NAME}` }], onlineBackend)).rejects.toBeTruthy();
    expect(f).not.toHaveBeenCalled();
  });

  it("RoutingLlmClient avec le VRAI makeOnline : chat (analyses, e-mails, échéances, /v1/chat/completions)", async () => {
    setGlinerDetector(brokenGliner);
    const f = stubGlobalFetch([]);
    const loc = local();
    const client = new RoutingLlmClient({ local: loc, resolve: () => onlineBackend });
    await expect(client.chat({ model: "m", messages })).rejects.toBeTruthy();
    expect(f).not.toHaveBeenCalled();
    expect(loc.chat).not.toHaveBeenCalled();
  });

  it("RoutingLlmClient avec le VRAI makeOnline : chatStream", async () => {
    setGlinerDetector(brokenGliner);
    const f = stubGlobalFetch([]);
    const loc = local();
    const client = new RoutingLlmClient({ local: loc, resolve: () => onlineBackend });
    const consume = async () => {
      for await (const _ of client.chatStream({ model: "m", messages })) void _;
    };
    await expect(consume()).rejects.toBeTruthy();
    expect(f).not.toHaveBeenCalled();
    expect(loc.chatStream).not.toHaveBeenCalled();
  });

  it("compaction (summarizeConversation) via RoutingLlmClient réel", async () => {
    setGlinerDetector(brokenGliner);
    const f = stubGlobalFetch([]);
    const client = new RoutingLlmClient({ local: local(), resolve: () => onlineBackend });
    await expect(
      summarizeConversation({ llm: client, model: "m", previousSummary: null, messages: [{ role: "user", content: `Client ${NAME}` }] }),
    ).rejects.toBeTruthy();
    expect(f).not.toHaveBeenCalled();
  });

  it("OpenAiCompatLlmClient.chatStream", async () => {
    setGlinerDetector(brokenGliner);
    const calls: Call[] = [];
    const inner = recordingFetch(calls);
    const client = new OpenAiCompatLlmClient({ providerId: "openrouter", baseUrl: onlineBackend.baseUrl, apiKey: "k", modelId: "m", fetch: inner });
    const consume = async () => {
      for await (const _ of client.chatStream({ model: "m", messages })) void _;
    };
    await expect(consume()).rejects.toBeTruthy();
    expect(inner).not.toHaveBeenCalled();
  });
});

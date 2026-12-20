// U7-0 — masquage fermé par défaut et politique rattachée au fournisseur.
// Le masquage se décide sur le type du moteur (`kind: "online"`), jamais sur l'URL ni sur
// la présence d'une clé ; la politique (zdr, data_collection, en-têtes) se lit sur la fiche.
// Données FICTIVES uniquement ; GLiNER simulé, aucun appel réseau réel.
import { afterEach, describe, expect, it, vi } from "vitest";
import { generateText } from "ai";
import { setGlinerDetector, type GlinerDetector, type PiiEntity } from "@praxia/pii-detector";
import { agentModelConfigFor, createAgentModel } from "../../src/api/v1/praxia/agent/model.js";
import { resolveChatBackend } from "../../src/llm/chat-backend.js";
import { OpenAiCompatLlmClient } from "../../src/llm/openai-compat-llm-client.js";
import { OnlinePseudonymizationError } from "../../src/llm/online-pseudonymizer.js";
import type * as PiiBootstrap from "../../src/pii-bootstrap.js";

const NAME = "Paul Lemarchand";
const FAKE_KEY = "sk-or-v1-FAKEFAKEFAKEFAKE0000abcd";
const EU_OPENROUTER = "https://eu.openrouter.ai/api/v1";
const DEV_HOST = "https://llm.exemple.test/v1";

// Présence du modèle GLiNER sur le disque : simulée, pour que le résultat ne dépende pas de la machine
// (`~/.praxia/models` présent ou non). Installé = « détecteur en panne » ; absent = « détecteur manquant ».
const gliner = vi.hoisted((): { installed: boolean } => ({ installed: true }));
vi.mock("../../src/pii-bootstrap.js", async (importOriginal) => ({
  ...(await importOriginal<typeof PiiBootstrap>()),
  backendGlinerInstalled: () => gliner.installed,
  backendGlinerStatus: () => (gliner.installed ? { state: "ready", percent: 100 } : { state: "missing", percent: 0 }),
}));

afterEach(() => {
  setGlinerDetector(null);
  gliner.installed = true;
});

/** Faux GLiNER : un `person_name` pour chaque occurrence exacte de NAME. */
const fakeGliner: GlinerDetector = {
  detect(text: string): Promise<PiiEntity[]> {
    const out: PiiEntity[] = [];
    for (let i = text.indexOf(NAME); i >= 0; i = text.indexOf(NAME, i + 1)) {
      out.push({ type: "person_name", method: "gliner", start: i, end: i + NAME.length, value: NAME, confidence: 0.99 });
    }
    return Promise.resolve(out);
  },
};
/** Détecteur en panne : toute détection échoue. */
const brokenGliner: GlinerDetector = { detect: () => Promise.reject(new Error("GLiNER indisponible")) };

interface Call {
  url: string;
  body: string;
  headers: Headers;
}

function recordingFetch(calls: Call[]) {
  return vi.fn((input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    calls.push({
      url: input instanceof Request ? input.url : input.toString(),
      body: typeof init?.body === "string" ? init.body : "",
      headers: new Headers(init?.headers),
    });
    return Promise.resolve(
      new Response(
        JSON.stringify({
          id: "gen-1",
          object: "chat.completion",
          created: 0,
          model: "m",
          choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
  });
}

function policyOf(call: Call | undefined): unknown {
  return (JSON.parse(call?.body ?? "{}") as { provider?: unknown }).provider;
}

/** Erreur d'origine : le SDK peut l'envelopper (`cause`, `lastError`, `errors`). */
function rootError(err: unknown): unknown {
  let e: unknown = err;
  for (let i = 0; i < 5 && e && !(e instanceof OnlinePseudonymizationError); i++) {
    const o = e as { cause?: unknown; lastError?: unknown };
    e = o.lastError ?? o.cause;
  }
  return e;
}

describe("createAgentModel — masquage décidé par le type du moteur", () => {
  it("en ligne SANS clé (hôte non vérifié) : hôte hors liste fixe, aucun appel", async () => {
    setGlinerDetector(fakeGliner);
    const calls: Call[] = [];
    const model = createAgentModel({ kind: "online", providerId: "unverified", baseUrl: DEV_HOST, modelId: "m", fetch: recordingFetch(calls) });
    const err = await generateText({ model, prompt: `Bonjour ${NAME}`, maxRetries: 0 }).catch((e: unknown) => e);
    expect((rootError(err) as OnlinePseudonymizationError).reason).toBe("host_not_allowed");
    expect(calls).toHaveLength(0);
  });

  it("en ligne à clé vide, détecteur en panne : aucun appel au modèle, OnlinePseudonymizationError", async () => {
    setGlinerDetector(brokenGliner);
    const calls: Call[] = [];
    const inner = recordingFetch(calls);
    // Hôte de la liste fixe : c'est bien le détecteur qui refuse, pas la barrière d'hôte.
    const model = createAgentModel({ kind: "online", providerId: "openrouter", baseUrl: EU_OPENROUTER, modelId: "m", apiKey: "  ", fetch: inner });
    const err = await generateText({ model, prompt: `Bonjour ${NAME}`, maxRetries: 0 }).catch((e: unknown) => e);
    expect(rootError(err)).toBeInstanceOf(OnlinePseudonymizationError);
    expect((rootError(err) as OnlinePseudonymizationError).reason).toBe("detector_unavailable");
    expect(inner).not.toHaveBeenCalled();
  });

  it("OpenRouter sur eu.openrouter.ai : politique de la fiche ET masquage", async () => {
    setGlinerDetector(fakeGliner);
    const calls: Call[] = [];
    const model = createAgentModel({
      kind: "online",
      providerId: "openrouter",
      baseUrl: EU_OPENROUTER,
      modelId: "qwen/qwen3.8-27b",
      apiKey: FAKE_KEY,
      fetch: recordingFetch(calls),
    });
    await generateText({ model, prompt: `Bonjour ${NAME}`, maxRetries: 0 });
    expect(calls[0]?.url).toBe(`${EU_OPENROUTER}/chat/completions`);
    expect(policyOf(calls[0])).toEqual({ data_collection: "deny", zdr: true });
    expect(calls[0]?.headers.get("x-title")).toBe("Praxia");
    expect(calls[0]?.body).not.toContain(NAME);
  });

  it("non vérifié (dev, autre hôte) : refusé avant l'envoi, même avec une clé", async () => {
    setGlinerDetector(fakeGliner);
    const calls: Call[] = [];
    const model = createAgentModel({ kind: "online", providerId: "unverified", baseUrl: DEV_HOST, modelId: "m", apiKey: FAKE_KEY, fetch: recordingFetch(calls) });
    const err = await generateText({ model, prompt: `Bonjour ${NAME}`, maxRetries: 0 }).catch((e: unknown) => e);
    expect((rootError(err) as OnlinePseudonymizationError).reason).toBe("host_not_allowed");
    expect(calls).toHaveLength(0);
  });

  it("local (Ollama) : ni masquage ni politique, même détecteur en panne", async () => {
    setGlinerDetector(brokenGliner);
    const calls: Call[] = [];
    const model = createAgentModel({ kind: "local", baseUrl: "http://127.0.0.1:11434/v1", modelId: "gemma4:e4b", fetch: recordingFetch(calls) });
    await generateText({ model, prompt: `Bonjour ${NAME}`, maxRetries: 0 });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toContain(NAME);
    expect(policyOf(calls[0])).toBeUndefined();
    expect(calls[0]?.headers.get("x-title")).toBeNull();
  });
});

describe("OpenAiCompatLlmClient — politique lue sur la fiche", () => {
  const messages = [{ role: "user" as const, content: `Bonjour ${NAME}` }];

  it("OpenRouter sur eu.openrouter.ai : politique, en-têtes et masquage", async () => {
    setGlinerDetector(fakeGliner);
    const calls: Call[] = [];
    const client = new OpenAiCompatLlmClient({ providerId: "openrouter", baseUrl: EU_OPENROUTER, apiKey: FAKE_KEY, modelId: "m", fetch: recordingFetch(calls) });
    await client.chat({ model: "m", messages });
    expect(policyOf(calls[0])).toEqual({ data_collection: "deny", zdr: true });
    expect(calls[0]?.headers.get("x-title")).toBe("Praxia");
    expect(calls[0]?.body).not.toContain(NAME);
  });

  it("non vérifié : hôte hors liste fixe, refusé avant l'envoi", async () => {
    setGlinerDetector(fakeGliner);
    const calls: Call[] = [];
    const client = new OpenAiCompatLlmClient({ providerId: "unverified", baseUrl: DEV_HOST, apiKey: "", modelId: "m", fetch: recordingFetch(calls) });
    const err = await client.chat({ model: "m", messages }).catch((e: unknown) => e);
    expect((err as OnlinePseudonymizationError).reason).toBe("host_not_allowed");
    expect(calls).toHaveLength(0);
  });

  it("détecteur en panne : aucun appel, OnlinePseudonymizationError telle quelle", async () => {
    setGlinerDetector(brokenGliner);
    const calls: Call[] = [];
    const inner = recordingFetch(calls);
    const client = new OpenAiCompatLlmClient({ providerId: "openrouter", baseUrl: EU_OPENROUTER, apiKey: "", modelId: "m", fetch: inner });
    const err = await client.chat({ model: "m", messages }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OnlinePseudonymizationError);
    expect((err as OnlinePseudonymizationError).reason).toBe("detector_unavailable");
    expect(inner).not.toHaveBeenCalled();
  });

  it("détecteur absent du disque : detector_missing, aucun appel", async () => {
    gliner.installed = false;
    setGlinerDetector(brokenGliner);
    const calls: Call[] = [];
    const inner = recordingFetch(calls);
    const client = new OpenAiCompatLlmClient({ providerId: "openrouter", baseUrl: EU_OPENROUTER, apiKey: "", modelId: "m", fetch: inner });
    const err = await client.chat({ model: "m", messages }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OnlinePseudonymizationError);
    expect((err as OnlinePseudonymizationError).reason).toBe("detector_missing");
    expect(inner).not.toHaveBeenCalled();
  });
});

describe("resolveChatBackend — fournisseur du moteur en ligne", () => {
  const devEnv = (baseUrl: string): NodeJS.ProcessEnv => ({
    PRAXIA_AGENT_BASE_URL: baseUrl,
    PRAXIA_AGENT_API_KEY: FAKE_KEY,
    PRAXIA_AGENT_MODEL: "qwen/qwen3.8-27b",
  });

  it("réglage du cabinet : fournisseur openrouter", () => {
    const b = resolveChatBackend({
      cabinet_id: "cab-1",
      env: {},
      store: {
        get: () => ({
          mode: "online",
          provider: "openrouter",
          modelId: "qwen/qwen3.8-27b",
          apiKey: FAKE_KEY,
          consentAt: "2026-11-14T10:00:00.000Z",
          consentVersion: 2,
          acks: ["understood", "openrouter_zdr_only"],
          updatedAt: "2026-11-14T10:00:00.000Z",
        }),
        set: () => {
          throw new Error("not used");
        },
      },
    });
    expect(b).toMatchObject({ kind: "online", providerId: "openrouter" });
    expect(agentModelConfigFor(b)).toMatchObject({ kind: "online", providerId: "openrouter" });
  });

  it("dev, hôte OpenRouter (global ou UE) : fournisseur openrouter", () => {
    for (const url of ["https://openrouter.ai/api/v1", EU_OPENROUTER]) {
      const b = resolveChatBackend({ cabinet_id: "cab-1", env: devEnv(url), store: null });
      expect(b).toMatchObject({ kind: "online", providerId: "openrouter", source: "env" });
    }
  });

  it("dev, autre hôte : en ligne, fournisseur non vérifié", () => {
    const b = resolveChatBackend({ cabinet_id: "cab-1", env: devEnv(DEV_HOST), store: null });
    expect(b).toMatchObject({ kind: "online", providerId: "unverified", baseUrl: DEV_HOST });
    expect(agentModelConfigFor(b)).toMatchObject({ kind: "online", providerId: "unverified" });
  });

  it("app packagée : le repli env reste refusé, quel que soit l'hôte", () => {
    for (const url of ["https://openrouter.ai/api/v1", EU_OPENROUTER, DEV_HOST]) {
      const b = resolveChatBackend({ cabinet_id: "cab-1", env: { ...devEnv(url), PRAXIA_STRICT_CORS: "1" }, store: null });
      expect(b.kind).toBe("local");
    }
  });

  it("moteur local : config agent de type local", () => {
    const b = resolveChatBackend({ cabinet_id: "cab-1", env: {}, store: null });
    expect(agentModelConfigFor(b)).toMatchObject({ kind: "local" });
  });
});

describe.each([
  ["scaleway", "https://api.scaleway.ai/v1", "https://api.eu.mistral.ai/v1"],
  ["ovhcloud", "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1", "https://api.scaleway.ai/v1"],
  ["openai", "https://api.openai.com/v1", "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1"],
] as const)("fournisseur compatible OpenAI %s : fermé par défaut", (providerId, baseUrl, otherBaseUrl) => {
  const KEY = "compat-FAKEKEY-0123456789-wxyz";
  const messages = [{ role: "user" as const, content: `Bonjour ${NAME}` }];

  it("détecteur absent : detector_missing, aucun appel (agent et client)", async () => {
    gliner.installed = false;
    setGlinerDetector(brokenGliner);
    const calls: Call[] = [];
    const model = createAgentModel({ kind: "online", providerId, baseUrl, modelId: "m", apiKey: KEY, fetch: recordingFetch(calls) });
    const err = await generateText({ model, prompt: `Bonjour ${NAME}`, maxRetries: 0 }).catch((e: unknown) => e);
    expect((rootError(err) as OnlinePseudonymizationError).reason).toBe("detector_missing");
    const client = new OpenAiCompatLlmClient({ providerId, baseUrl, apiKey: KEY, modelId: "m", fetch: recordingFetch(calls) });
    const err2 = await client.chat({ model: "m", messages }).catch((e: unknown) => e);
    expect((err2 as OnlinePseudonymizationError).reason).toBe("detector_missing");
    expect(calls).toHaveLength(0);
  });

  it("hôte d'un autre fournisseur : host_not_allowed, aucun appel, même détecteur prêt", async () => {
    setGlinerDetector(fakeGliner);
    const calls: Call[] = [];
    const model = createAgentModel({ kind: "online", providerId, baseUrl: otherBaseUrl, modelId: "m", apiKey: KEY, fetch: recordingFetch(calls) });
    const err = await generateText({ model, prompt: `Bonjour ${NAME}`, maxRetries: 0 }).catch((e: unknown) => e);
    expect((rootError(err) as OnlinePseudonymizationError).reason).toBe("host_not_allowed");
    const client = new OpenAiCompatLlmClient({ providerId, baseUrl: otherBaseUrl, apiKey: KEY, modelId: "m", fetch: recordingFetch(calls) });
    const err2 = await client.chat({ model: "m", messages }).catch((e: unknown) => e);
    expect((err2 as OnlinePseudonymizationError).reason).toBe("host_not_allowed");
    expect(calls).toHaveLength(0);
  });

  it("détecteur en panne (installé) : detector_unavailable, aucun appel (agent et client)", async () => {
    setGlinerDetector(brokenGliner);
    const calls: Call[] = [];
    const model = createAgentModel({ kind: "online", providerId, baseUrl, modelId: "m", apiKey: KEY, fetch: recordingFetch(calls) });
    const err = await generateText({ model, prompt: `Bonjour ${NAME}`, maxRetries: 0 }).catch((e: unknown) => e);
    expect((rootError(err) as OnlinePseudonymizationError).reason).toBe("detector_unavailable");
    const client = new OpenAiCompatLlmClient({ providerId, baseUrl, apiKey: KEY, modelId: "m", fetch: recordingFetch(calls) });
    const err2 = await client.chat({ model: "m", messages }).catch((e: unknown) => e);
    expect(err2).toBeInstanceOf(OnlinePseudonymizationError);
    expect((err2 as OnlinePseudonymizationError).reason).toBe("detector_unavailable");
    expect(calls).toHaveLength(0);
  });

  it("OpenAiCompatLlmClient, détecteur prêt : envoie vers l'hôte de la fiche, clé en en-tête, masqué, réponse lue", async () => {
    setGlinerDetector(fakeGliner);
    const calls: Call[] = [];
    const client = new OpenAiCompatLlmClient({ providerId, baseUrl, apiKey: KEY, modelId: "m", fetch: recordingFetch(calls) });
    const r = await client.chat({ model: "m", messages });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${baseUrl}/chat/completions`);
    expect(calls[0]?.headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(calls[0]?.body).not.toContain(NAME);
    expect(policyOf(calls[0])).toBeUndefined();
    expect(calls[0]?.headers.get("x-title")).toBeNull();
    expect(r.message.content).toBe("ok");
  });

  it("détecteur prêt, hôte de la fiche : masqué, sans politique ni en-tête OpenRouter", async () => {
    setGlinerDetector(fakeGliner);
    const calls: Call[] = [];
    const model = createAgentModel({ kind: "online", providerId, baseUrl, modelId: "m", apiKey: KEY, fetch: recordingFetch(calls) });
    await generateText({ model, prompt: `Bonjour ${NAME}`, maxRetries: 0 });
    expect(calls[0]?.url).toBe(`${baseUrl}/chat/completions`);
    expect(calls[0]?.body).not.toContain(NAME);
    expect(policyOf(calls[0])).toBeUndefined();
    expect(calls[0]?.headers.get("x-title")).toBeNull();
  });
});

describe("OnlineModelHttpError : statut seul, jamais le message du fournisseur", () => {
  it("401 d'OpenAI recopiant un fragment de clé : message réduit au statut", async () => {
    setGlinerDetector(fakeGliner);
    const fetch = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ error: { message: "Incorrect API key provided: sk-proj-****abcd1234efgh" } }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    const client = new OpenAiCompatLlmClient({ providerId: "openai", baseUrl: "https://api.openai.com/v1", apiKey: "sk-proj-FAKE0000000000000000", modelId: "m", fetch });
    const err = (await client.chat({ model: "m", messages: [{ role: "user", content: "x" }] }).catch((e: unknown) => e)) as Error & { statusCode: number };
    expect(err.name).toBe("OnlineModelHttpError");
    expect(err.statusCode).toBe(401);
    expect(err.message).toBe("Modèle en ligne : HTTP 401");
    expect(JSON.stringify({ m: err.message, s: err.stack })).not.toMatch(/sk-proj|Incorrect/);
  });
});

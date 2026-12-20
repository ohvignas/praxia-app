// Contexte « Auto » : fenêtre lue chez le fournisseur, gardée en cache, jamais un nombre figé par modèle.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ONLINE_PROVIDERS } from "@praxia/model-selector";
import { resolveChatBackend } from "../../src/llm/chat-backend.js";
import { hostsForRequest, refreshOnlineWindows, resetOnlineWindows } from "../../src/llm/online-context-window.js";
import { withOnlinePolicy } from "../../src/llm/openrouter.js";
import { RoutingLlmClient } from "../../src/llm/routing-llm-client.js";
import type { AiModelSettings } from "../../src/persistence/ai-model-settings-store.js";

const KEY = "sk-or-v1-FAKEFAKEFAKEFAKE0000abcd";
const QWEN4 = "qwen/qwen4-35b-a3b";
const QWEN38 = "qwen/qwen3.8-27b";
const POLICY = ONLINE_PROVIDERS.openrouter.policy;
const TARGET = { providerId: "openrouter", apiKey: KEY } as const;

const host = (model_id: string, tag: string, context_length: number) => ({
  model_id, tag, context_length, max_prompt_tokens: null, supported_parameters: ["tools"], service_tier: null, status: 0,
});
const ZDR = {
  data: [
    host(QWEN4, "makora/fp4", 1_048_576),
    host(QWEN4, "venice/fp8", 500_000),
    host(QWEN38, "deepinfra/fp8", 262_144),
    host(QWEN38, "cerebras/fp16", 65_536),
    host("vendor/perso", "x/fp8", 200_000),
  ],
};
const okFetch = (body: unknown = ZDR) => vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(new Response(JSON.stringify(body))));
const downFetch = () => vi.fn(() => Promise.reject(new TypeError("fetch failed")));

function backend(over: Partial<AiModelSettings> = {}, env: NodeJS.ProcessEnv = {}) {
  const settings: AiModelSettings = {
    mode: "online",
    provider: "openrouter",
    modelId: QWEN4,
    apiKey: KEY,
    consentAt: "2026-11-14T10:00:00.000Z",
    consentVersion: 2,
    acks: ["understood", "openrouter_zdr_only"],
    updatedAt: "2026-11-14T10:00:00.000Z",
    ...over,
  };
  const b = resolveChatBackend({ cabinet_id: "cab-1", env, store: { get: () => settings, set: () => settings } });
  if (b.kind !== "online") throw new Error("moteur en ligne attendu");
  return b;
}

beforeEach(() => resetOnlineWindows());
afterEach(() => resetOnlineWindows());

describe("Auto et valeur choisie", () => {
  it("Auto suit le changement de modèle : plus grande fenêtre des hébergeurs sans conservation", async () => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch() });
    expect(backend()).toMatchObject({ numCtx: 1_048_576, windowTokens: 1_048_576 });
    expect(backend({ modelId: QWEN38 })).toMatchObject({ numCtx: 262_144, windowTokens: 262_144 });
  });

  it("valeur réduite respectée ; valeur trop grande ramenée à la fenêtre du modèle", async () => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch() });
    expect(backend({ contextLimit: 131_072 }).numCtx).toBe(131_072);
    expect(backend({ modelId: QWEN38, contextLimit: 900_000 }).numCtx).toBe(262_144);
  });

  it("PRAXIA_AGENT_NUM_CTX garde la priorité, bornée elle aussi", async () => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch() });
    expect(backend({ contextLimit: 131_072 }, { PRAXIA_AGENT_NUM_CTX: "40000" }).numCtx).toBe(40_000);
    expect(backend({}, { PRAXIA_AGENT_NUM_CTX: "9000000" }).numCtx).toBe(1_048_576);
  });

  it("modèle personnalisé : fenêtre lue chez le fournisseur", async () => {
    const perso = { modelId: "vendor/perso", verifiedModels: [{ id: "vendor/perso", contextTokens: null, unverified: true as const }] };
    expect(backend(perso)).toMatchObject({ numCtx: 65_536, windowTokens: null });
    await refreshOnlineWindows(TARGET, { fetch: okFetch() });
    expect(backend(perso).numCtx).toBe(200_000);
  });

  it("taille introuvable : 65 536 par prudence, signalée inconnue ; une valeur choisie est respectée", () => {
    const perso = { modelId: "vendor/inconnu", verifiedModels: [{ id: "vendor/inconnu", contextTokens: null, unverified: true as const }] };
    expect(backend(perso)).toMatchObject({ numCtx: 65_536, windowTokens: null });
    expect(backend({ ...perso, contextLimit: 100_000 })).toMatchObject({ numCtx: 100_000, windowTokens: null });
  });
});

describe("lecture et cache", () => {
  it("fournisseur injoignable : dernière valeur connue de la table, aucune erreur, pas de nouvel essai immédiat", async () => {
    const f = downFetch();
    await refreshOnlineWindows(TARGET, { fetch: f, now: () => 0 });
    expect(backend()).toMatchObject({ numCtx: 500_000, windowTokens: 500_000 });
    await refreshOnlineWindows(TARGET, { fetch: f, now: () => 1_000 });
    expect(f).toHaveBeenCalledTimes(1);
    const back = okFetch();
    await refreshOnlineWindows(TARGET, { fetch: back, now: () => 61_000 });
    expect(backend().numCtx).toBe(1_048_576);
  });

  it("lu une fois par jour ; panne au rafraîchissement : la valeur lue reste", async () => {
    const f = okFetch();
    await refreshOnlineWindows(TARGET, { fetch: f, now: () => 0 });
    await refreshOnlineWindows(TARGET, { fetch: f, now: () => 3_600_000 });
    expect(f).toHaveBeenCalledTimes(1);
    await refreshOnlineWindows(TARGET, { fetch: downFetch(), now: () => 25 * 3_600_000 });
    expect(backend().numCtx).toBe(1_048_576);
  });

  it("périmée après 24 h : la nouvelle valeur remplace l'ancienne", async () => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch(), now: () => 0 });
    const smaller = okFetch({ data: [host(QWEN4, "venice/fp8", 500_000)] });
    await refreshOnlineWindows(TARGET, { fetch: smaller, now: () => 24 * 3_600_000 });
    expect(smaller).toHaveBeenCalledOnce();
    expect(backend().numCtx).toBe(500_000);
  });

  const unusable = { ...host(QWEN4, "makora/fp4", 1_048_576), status: -2 };
  it.each([
    ["liste vide", { data: [] }],
    ["aucun hébergeur utilisable", { data: [unusable] }],
    ["tailles aberrantes", { data: [host(QWEN4, "a", 1), host(QWEN4, "b", 900), host(QWEN4, "c", 1e15)] }],
  ])("%s en 200 = panne : fenêtre et hébergeurs de la dernière bonne lecture gardés, nouvel essai après 60 s", async (_label, body) => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch(), now: () => 0 });
    const day = 25 * 3_600_000;
    await refreshOnlineWindows(TARGET, { fetch: okFetch(body), now: () => day });
    expect(backend().numCtx).toBe(1_048_576);
    expect(hostsForRequest(QWEN4, 1_500_000)).toEqual(["makora/fp4"]);
    const retry = okFetch();
    await refreshOnlineWindows(TARGET, { fetch: retry, now: () => day + 61_000 });
    expect(retry).toHaveBeenCalledOnce();
  });

  it("réseau coupé au rafraîchissement : le filtre des hébergeurs reste", async () => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch(), now: () => 0 });
    await refreshOnlineWindows(TARGET, { fetch: downFetch(), now: () => 25 * 3_600_000 });
    expect(hostsForRequest(QWEN4, 1_500_000)).toEqual(["makora/fp4"]);
  });

  it("un seul modèle sans hébergeur utilisable : sa dernière lecture reste, les autres suivent la nouvelle", async () => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch(), now: () => 0 });
    await refreshOnlineWindows(TARGET, { fetch: okFetch({ data: [unusable, host(QWEN38, "deepinfra/fp8", 131_072)] }), now: () => 25 * 3_600_000 });
    expect(backend().numCtx).toBe(1_048_576);
    expect(backend({ modelId: QWEN38 }).numCtx).toBe(131_072);
  });

  it.each([1, 900, 1e15])("taille aberrante %d jamais lue : la table s'applique", async (tokens) => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch({ data: [host(QWEN4, "a", tokens), host(QWEN38, "b", 262_144)] }) });
    expect(backend().numCtx).toBe(500_000);
    const saved = { verifiedModels: [{ id: QWEN4, contextTokens: tokens }] };
    resetOnlineWindows();
    expect(backend(saved).numCtx).toBe(500_000);
  });

  it("un vrai très grand modèle n'est pas plafonné", async () => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch({ data: [host(QWEN4, "a", 20_000_000)] }) });
    expect(backend().numCtx).toBe(20_000_000);
  });

  it("hébergeur inutilisable : ni compté dans la fenêtre, ni imposé", async () => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch({ data: [unusable, host(QWEN4, "venice/fp8", 500_000), host(QWEN4, "petit", 65_536)] }) });
    expect(backend().numCtx).toBe(500_000);
    expect(hostsForRequest(QWEN4, 600_000)).toEqual(["venice/fp8"]);
    expect(hostsForRequest(QWEN4, 50_000_000)).toEqual(["venice/fp8"]);
  });

  it("aucun hébergeur au palier normal : le palier n'est pas exigé (la requête serait refusée)", async () => {
    const flex = { ...host("vendor/flex", "x/flex", 200_000), service_tier: "flex" };
    await refreshOnlineWindows(TARGET, { fetch: okFetch({ data: [...ZDR.data, flex] }) });
    expect(withOnlinePolicy({ model: "vendor/flex" }, {}, POLICY)).not.toHaveProperty("service_tier");
    expect(withOnlinePolicy({ model: QWEN4 }, {}, POLICY)).toHaveProperty("service_tier", "default");
  });

  it("sans lecture : la taille de la liste enregistrée passe avant la table", () => {
    expect(backend({ verifiedModels: [{ id: QWEN4, contextTokens: 300_000 }] }).numCtx).toBe(300_000);
  });

  it("point d'accès européen et mondial : deux lectures distinctes", async () => {
    const f = okFetch();
    await refreshOnlineWindows({ ...TARGET, euEndpoint: true }, { fetch: f });
    await refreshOnlineWindows(TARGET, { fetch: f });
    expect(f.mock.calls.map((c) => c[0])).toEqual([
      "https://eu.openrouter.ai/api/v1/endpoints/zdr",
      "https://openrouter.ai/api/v1/endpoints/zdr",
    ]);
  });

  it("OpenRouter : la lecture part sans clé et sans corps", async () => {
    const f = okFetch();
    await refreshOnlineWindows(TARGET, { fetch: f });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://openrouter.ai/api/v1/endpoints/zdr");
    expect(JSON.stringify(init)).not.toContain(KEY);
    expect(init?.body).toBeUndefined();
  });

  it("autre fournisseur : fenêtre de sa propre liste de modèles", async () => {
    const f = okFetch({ data: [{ id: "mistral-small-latest", max_context_length: 131_072 }, { id: QWEN4, max_context_length: 99_000 }] });
    await refreshOnlineWindows({ providerId: "mistral", apiKey: "mk-FAKE" }, { fetch: f });
    expect(f.mock.calls[0]![0]).toBe("https://api.eu.mistral.ai/v1/models");
    // Les fenêtres d'un fournisseur ne valent pas pour un autre.
    expect(backend().numCtx).toBe(500_000);
  });

  it("moteur local : prepareContextWindow n'appelle rien", async () => {
    const prepareOnline = vi.fn(() => Promise.resolve());
    const make = (b: ReturnType<typeof resolveChatBackend>) =>
      new RoutingLlmClient({ local: {} as never, resolve: () => b, prepareOnline });
    await make({ kind: "local", baseUrl: "http://127.0.0.1:11434/v1", modelId: "m", numCtx: 8192 }).prepareContextWindow();
    expect(prepareOnline).not.toHaveBeenCalled();
    await make(backend()).prepareContextWindow();
    expect(prepareOnline).toHaveBeenCalledOnce();
  });
});

describe("routage selon la taille de la requête", () => {
  const send = (chars: number, model = QWEN4) =>
    withOnlinePolicy({ model, messages: [{ role: "user", content: "x".repeat(chars) }] }, {}, POLICY).provider;

  it("petite requête : aucun hébergeur imposé", async () => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch() });
    expect(send(1000)).toEqual({ data_collection: "deny", zdr: true });
  });

  it("longue requête : seulement les hébergeurs assez grands, toujours deny et zdr", async () => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch() });
    expect(send(1_500_000)).toEqual({ data_collection: "deny", zdr: true, only: ["makora/fp4"] });
    expect(send(200_000, QWEN38)).toEqual({ data_collection: "deny", zdr: true, only: ["deepinfra/fp8"] });
  });

  it("la place de la réponse compte : un hébergeur rempli par la seule question est écarté", async () => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch() });
    // 2 caractères par jeton ; réserve de 500 000 / 32 = 15 625 jetons.
    expect(hostsForRequest(QWEN4, 2 * (500_000 - 15_625))).toBeNull();
    expect(hostsForRequest(QWEN4, 2 * (500_000 - 15_624))).toEqual(["makora/fp4"]);
  });

  it("plus grand que tous d'après l'estimation : les plus grands, jamais hors de la liste sans conservation", async () => {
    await refreshOnlineWindows(TARGET, { fetch: okFetch() });
    expect(hostsForRequest(QWEN4, 50_000_000)).toEqual(["makora/fp4"]);
  });

  it("liste non lue ou modèle inconnu : politique inchangée", () => {
    expect(send(1_500_000)).toEqual({ data_collection: "deny", zdr: true });
    expect(hostsForRequest("vendor/inconnu", 10)).toBeNull();
  });
});

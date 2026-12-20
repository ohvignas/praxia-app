// U7 T1 — fournisseur Mistral de bout en bout côté serveur : (fournisseur, modèle) dans la liste blanche, cases d'accord
// persistées, masquage GLiNER strict, audit `online` + raison = id du fournisseur, clé jamais renvoyée.
// Données FICTIVES ; GLiNER simulé ; fetch simulé, aucun appel réseau réel.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deriveKey, generateSalt } from "@praxia/storage";
import { setGlinerDetector, type GlinerDetector, type PiiEntity } from "@praxia/pii-detector";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { AiModelSettingsStore } from "../../src/persistence/ai-model-settings-store.js";
import { resolveChatBackend } from "../../src/llm/chat-backend.js";
import { isAllowedProviderModel, resolveProviderModel } from "../../src/llm/online-model-allowlist.js";
import { modelAllowedWithoutWeb } from "../../src/api/v1/praxia/agent/web-tools-policy.js";
import { OpenAiCompatLlmClient } from "../../src/llm/openai-compat-llm-client.js";
import { OnlinePseudonymizationError } from "../../src/llm/online-pseudonymizer.js";
import { RoutingLlmClient } from "../../src/llm/routing-llm-client.js";
import { egressRouting } from "../../src/api/v1/audit-routing.js";
import { aiModelSettingsUpdateRequest } from "../../src/api/v1/praxia/settings/types.js";
import {
  handleAiModelModels,
  handleGetAiModelSettings,
  handlePutAiModelSettings,
  handlePutProviderSettings,
  handleTestAiModelConnection,
} from "../../src/api/v1/praxia/settings/ai-model-handlers.js";
import { makePraxiaCtx } from "../praxia/_fixtures.js";

const KEY = "mistral-FAKEKEY-0123456789-wxyz";
const NAME = "Paul Lemarchand";
const CONSENT = "2026-11-25T10:00:00.000Z";
const MODEL = "mistral-small-latest";

afterEach(() => setGlinerDetector(null));

function freshStore() {
  const key = deriveKey("k", generateSalt());
  const path = join(mkdtempSync(join(tmpdir(), "praxia-mistral-")), "praxia.db");
  const db = openPraxiaDb({ path, key });
  return { store: new AiModelSettingsStore(db), db, path, key };
}

/** Mistral en ligne, clé + consentement, sans les cases ni le modèle vérifié. */
function mistralOnline(store: AiModelSettingsStore) {
  store.setProvider({ cabinet_id: "cab-1", providerId: "mistral", apiKey: KEY });
  store.set({ cabinet_id: "cab-1", mode: "online", providerId: "mistral", modelId: MODEL, consentAt: CONSENT });
}

const fakeGliner: GlinerDetector = {
  detect(text: string): Promise<PiiEntity[]> {
    const out: PiiEntity[] = [];
    for (let i = text.indexOf(NAME); i >= 0; i = text.indexOf(NAME, i + 1)) {
      out.push({ type: "person_name", method: "gliner", start: i, end: i + NAME.length, value: NAME, confidence: 0.99 });
    }
    return Promise.resolve(out);
  },
};

function okChat() {
  return vi.fn((_url: string, _init?: RequestInit) =>
    Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 })),
  );
}

describe("choix du moteur par couple (fournisseur, modèle)", () => {
  it("cases non cochées : RIEN ne part (moteur local)", () => {
    const { store } = freshStore();
    mistralOnline(store);
    store.setProvider({ cabinet_id: "cab-1", providerId: "mistral", verifiedModels: [{ id: MODEL, contextTokens: null }] });
    expect(resolveChatBackend({ cabinet_id: "cab-1", env: {}, store }).kind).toBe("local");
    store.setProvider({ cabinet_id: "cab-1", providerId: "mistral", acks: ["understood"] });
    expect(resolveChatBackend({ cabinet_id: "cab-1", env: {}, store }).kind).toBe("local");
  });

  it("cases cochées mais modèle non vérifié chez Mistral : local", () => {
    const { store } = freshStore();
    mistralOnline(store);
    store.setProvider({ cabinet_id: "cab-1", providerId: "mistral", acks: ["understood", "mistral_paid_no_training"] });
    expect(resolveChatBackend({ cabinet_id: "cab-1", env: {}, store }).kind).toBe("local");
  });

  it("cases cochées ET modèle vérifié : en ligne vers l'hôte UE imposé, cases relues après réouverture", () => {
    const { store, db, path, key } = freshStore();
    mistralOnline(store);
    store.setProvider({
      cabinet_id: "cab-1",
      providerId: "mistral",
      acks: ["understood", "mistral_paid_no_training"],
      verifiedModels: [{ id: MODEL, contextTokens: 131072 }],
    });
    db.close();
    const reopened = new AiModelSettingsStore(openPraxiaDb({ path, key }));
    const b = resolveChatBackend({ cabinet_id: "cab-1", env: {}, store: reopened });
    expect(b).toMatchObject({ kind: "online", providerId: "mistral", baseUrl: "https://api.eu.mistral.ai/v1", modelId: MODEL, source: "settings" });
  });

  it("un modèle vérifié chez Mistral n'est pas permis chez OpenRouter (et inversement)", () => {
    // Liste par fournisseur : celle de Mistral ne vaut que pour Mistral ; OpenRouter lit la sienne (vide ici).
    const verified = [{ id: MODEL, contextTokens: null }];
    expect(isAllowedProviderModel("mistral", MODEL, verified)).toBe(true);
    expect(isAllowedProviderModel("openrouter", MODEL, [])).toBe(false);
    expect(isAllowedProviderModel("mistral", "qwen/qwen3.8-27b", [])).toBe(false);
  });

  it("garde de recherche web : couple vérifié permis, identifiant à recherche intégrée refusé même vérifié", () => {
    expect(modelAllowedWithoutWeb(MODEL, "mistral", [{ id: MODEL, contextTokens: null }])).toBe(true);
    expect(modelAllowedWithoutWeb("x-search-preview", "mistral", [{ id: "x-search-preview", contextTokens: null }])).toBe(false);
  });
});

describe("masquage GLiNER strict vers Mistral", () => {
  const client = (fetch: ReturnType<typeof okChat>) =>
    new OpenAiCompatLlmClient({ providerId: "mistral", baseUrl: "https://api.eu.mistral.ai/v1", apiKey: KEY, modelId: MODEL, fetch });

  it("GLiNER absent : erreur typée, rien ne part", async () => {
    const f = okChat();
    await expect(client(f).chat({ model: MODEL, messages: [{ role: "user", content: `Bonjour ${NAME}` }] })).rejects.toBeInstanceOf(
      OnlinePseudonymizationError,
    );
    expect(f).not.toHaveBeenCalled();
  });

  it("masquage en panne : erreur typée, rien ne part", async () => {
    setGlinerDetector({ detect: () => Promise.reject(new Error("panne")) });
    const f = okChat();
    await expect(client(f).chat({ model: MODEL, messages: [{ role: "user", content: `Bonjour ${NAME}` }] })).rejects.toBeInstanceOf(
      OnlinePseudonymizationError,
    );
    expect(f).not.toHaveBeenCalled();
  });

  it("GLiNER présent : nom masqué, aucun bloc `provider` OpenRouter, redirection refusée", async () => {
    setGlinerDetector(fakeGliner);
    const f = okChat();
    await client(f).chat({ model: MODEL, messages: [{ role: "user", content: `Bonjour ${NAME}` }] });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://api.eu.mistral.ai/v1/chat/completions");
    expect(init?.redirect).toBe("error");
    const body = JSON.parse(init?.body as string) as Record<string, unknown>;
    expect(JSON.stringify(body)).not.toContain(NAME);
    expect(body).not.toHaveProperty("provider");
  });
});

describe("audit : `online` + raison = id du fournisseur", () => {
  it("egressRouting nomme le fournisseur", () => {
    expect(egressRouting({ modelOnline: true, modelProvider: "mistral", legalOnline: true })).toEqual({
      routing_decision: "online",
      routing_reason: "mistral+legal-api",
    });
  });

  it("le client d'aiguillage expose le fournisseur du prochain appel", () => {
    const { store } = freshStore();
    mistralOnline(store);
    store.setProvider({
      cabinet_id: "cab-1",
      providerId: "mistral",
      acks: ["understood", "mistral_paid_no_training"],
      verifiedModels: [{ id: MODEL, contextTokens: null }],
    });
    const llm = new RoutingLlmClient({
      local: { chat: vi.fn(), embed: vi.fn(), listModels: vi.fn() },
      resolve: () => resolveChatBackend({ cabinet_id: "cab-1", env: {}, store }),
    });
    expect(llm.routingDecision()).toBe("online");
    expect(llm.routingProvider()).toBe("mistral");
  });
});

describe("liste blanche zod par couple", () => {
  const schema = aiModelSettingsUpdateRequest((p, m) => p === "mistral" && m === MODEL);
  it("accepte le couple vérifié, refuse le même modèle chez un autre fournisseur", () => {
    expect(schema.safeParse({ mode: "online", providerId: "mistral", modelId: MODEL }).success).toBe(true);
    expect(schema.safeParse({ mode: "online", providerId: "openrouter", modelId: MODEL }).success).toBe(false);
    expect(schema.safeParse({ mode: "online", providerId: "openai", modelId: MODEL }).success).toBe(false);
  });
  it("clé Mistral : format générique sans espace ; clé OpenRouter : préfixe sk-or-", () => {
    expect(schema.safeParse({ mode: "local", providerId: "mistral", apiKey: KEY }).success).toBe(true);
    expect(schema.safeParse({ mode: "local", providerId: "mistral", apiKey: "a b" }).success).toBe(false);
    expect(schema.safeParse({ mode: "local", providerId: "openrouter", apiKey: KEY }).success).toBe(false);
  });
  it("cases : identifiants connus seulement", () => {
    expect(schema.safeParse({ mode: "local", providerId: "mistral", acks: ["understood"] }).success).toBe(true);
    expect(schema.safeParse({ mode: "local", providerId: "mistral", acks: ["n'importe quoi"] }).success).toBe(false);
  });
});

describe("handlers Réglages › Modèle IA — Mistral", () => {
  function ctxWithStore() {
    const { store } = freshStore();
    const ctx = makePraxiaCtx();
    Object.assign(ctx, { aiModelSettings: store });
    return { ctx, store };
  }

  it("PUT clé + cases, puis GET : clé jamais renvoyée, état par fournisseur", async () => {
    const { ctx } = ctxWithStore();
    const put = await handlePutAiModelSettings(
      { mode: "local", providerId: "mistral", apiKey: KEY, acks: ["understood", "mistral_paid_no_training"] },
      "valid-token",
      ctx,
    );
    expect(put.ok).toBe(true);
    const get = await handleGetAiModelSettings("valid-token", ctx);
    expect(JSON.stringify(put)).not.toContain(KEY);
    expect(JSON.stringify(get)).not.toContain(KEY);
    if (!get.ok) throw new Error("GET");
    const m = get.body.providers.find((p) => p.providerId === "mistral");
    expect(m).toMatchObject({ hasKey: true, keyHint: "…wxyz", acks: ["understood", "mistral_paid_no_training"], acksComplete: true });
  });

  it("PUT en ligne refusé tant que les cases ne sont pas cochées", async () => {
    const { ctx, store } = ctxWithStore();
    store.setProvider({ cabinet_id: "cab-1", providerId: "mistral", apiKey: KEY, verifiedModels: [{ id: MODEL, contextTokens: null }] });
    const r = await handlePutAiModelSettings(
      { mode: "online", providerId: "mistral", modelId: MODEL, consent: true, acks: ["understood"] },
      "valid-token",
      ctx,
    );
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(store.get({ cabinet_id: "cab-1" })?.mode ?? "local").toBe("local");
  });

  it("PUT en ligne accepté avec les cases et un modèle vérifié", async () => {
    const { ctx, store } = ctxWithStore();
    store.setProvider({ cabinet_id: "cab-1", providerId: "mistral", apiKey: KEY, verifiedModels: [{ id: MODEL, contextTokens: null }] });
    const r = await handlePutAiModelSettings(
      { mode: "online", providerId: "mistral", modelId: MODEL, consent: true, acks: ["understood", "mistral_paid_no_training"] },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body).toMatchObject({ providerId: "mistral", mode: "online", effective: "online" });
  });

  it("Tester la clé : URL de la fiche, résultat typé, clé absente du résultat", async () => {
    const { ctx, store } = ctxWithStore();
    store.setProvider({ cabinet_id: "cab-1", providerId: "mistral", apiKey: KEY });
    const f = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(new Response("{}", { status: 401 })));
    const r = await handleTestAiModelConnection("valid-token", ctx, f, { providerId: "mistral" });
    expect(f.mock.calls[0]![0]).toBe("https://api.eu.mistral.ai/v1/models");
    expect(f.mock.calls[0]![1]?.redirect).toBe("error");
    expect(r).toMatchObject({ ok: true, body: { ok: false, outcome: "key_refused" } });
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it("rafraîchit la liste /models ; un modèle personnalisé hors liste est retenu, non vérifié, sans appel", async () => {
    const { ctx, store } = ctxWithStore();
    store.setProvider({ cabinet_id: "cab-1", providerId: "mistral", apiKey: KEY });
    const f = vi.fn(() => Promise.resolve(
      new Response(
        JSON.stringify({ data: [{ id: MODEL, capabilities: { completion_chat: true, function_calling: true } }] }),
        { status: 200 },
      )),
    );
    const refreshed = await handleAiModelModels({ providerId: "mistral" }, "valid-token", ctx, f);
    expect(refreshed).toMatchObject({ ok: true, body: { ok: true, models: [{ id: MODEL }] } });
    expect(store.getProvider({ cabinet_id: "cab-1", providerId: "mistral" })?.verifiedModels.map((m) => m.id)).toEqual([MODEL]);
    const custom = await handleAiModelModels({ providerId: "mistral", customModelId: "hors-liste" }, "valid-token", ctx, f);
    expect(custom).toMatchObject({ ok: true, body: { ok: true, models: [{ id: MODEL, origin: "verified" }, { id: "hors-liste", origin: "unverified" }] } });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("PUT réglage du fournisseur : clé et cases rangées sans changer le mode ni le fournisseur actif", async () => {
    const { ctx, store } = ctxWithStore();
    const r = await handlePutProviderSettings(
      { providerId: "mistral", apiKey: KEY, acks: ["understood", "mistral_paid_no_training"] },
      "valid-token",
      ctx,
    );
    expect(r).toMatchObject({ ok: true, body: { providerId: "mistral", hasKey: true, keyHint: "…wxyz", acksComplete: true } });
    expect(JSON.stringify(r)).not.toContain(KEY);
    expect(store.getProvider({ cabinet_id: "cab-1", providerId: "mistral" })?.apiKey).toBe(KEY);
    // Le mode et le fournisseur actif ne bougent pas.
    expect(store.get({ cabinet_id: "cab-1" })?.mode ?? "local").toBe("local");
    // Champ libre (URL) refusé ; clé effacée par null.
    const bad = await handlePutProviderSettings({ providerId: "mistral", baseUrl: "https://evil.test" }, "valid-token", ctx);
    expect(bad).toMatchObject({ ok: false, status: 400 });
    await handlePutProviderSettings({ providerId: "mistral", apiKey: null }, "valid-token", ctx);
    expect(store.getProvider({ cabinet_id: "cab-1", providerId: "mistral" })?.apiKey).toBeNull();
  });
});

describe("fail-closed : fournisseur inconnu, modèle hors liste", () => {
  it("resolveProviderModel : un modèle non permis donne null, jamais un modèle par défaut", () => {
    expect(resolveProviderModel("openrouter", "evil/model")).toBeNull();
    expect(resolveProviderModel("mistral", "inexistant")).toBeNull();
    expect(resolveProviderModel("openrouter", "qwen/qwen3.8-27b")).toBe("qwen/qwen3.8-27b");
  });

  it("fournisseur inconnu en base : mode local, aucune clé, aucun envoi", () => {
    const { store, db } = freshStore();
    mistralOnline(store);
    store.setProvider({ cabinet_id: "cab-1", providerId: "mistral", acks: ["understood", "mistral_paid_no_training"] });
    db.prepare("UPDATE ai_model_settings SET provider = 'fournisseur-retire' WHERE cabinet_id = 'cab-1'").run();
    const s = store.get({ cabinet_id: "cab-1" });
    expect(s?.mode).toBe("local");
    expect(s?.apiKey).toBeNull();
    expect(resolveChatBackend({ cabinet_id: "cab-1", env: {}, store }).kind).toBe("local");
  });
});

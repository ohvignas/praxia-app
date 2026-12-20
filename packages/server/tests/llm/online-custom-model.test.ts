// Lot d3 — modèle personnalisé : hors liste, accepté et marqué `unverified` (non vérifié par Praxia), pour chaque
// fournisseur branché, OpenRouter compris. Le masquage reste imposé : il dépend du type du moteur, jamais du modèle.
// Données FICTIVES ; GLiNER simulé ; fetch simulé, aucun appel réseau réel.
import { afterEach, describe, expect, it, vi } from "vitest";
import { setGlinerDetector, type GlinerDetector, type PiiEntity } from "@praxia/pii-detector";
import { missingAcks, type OnlineProviderId } from "@praxia/model-selector";
import {
  AiModelOnlineRequirementError,
  ONLINE_CONSENT_VERSION,
  type AiModelSettings,
  type AiModelSettingsSetArgs,
  type AiModelSettingsStoreApi,
  type ProviderSettings,
  type ProviderSettingsSetArgs,
} from "../../src/persistence/ai-model-settings-store.js";
import { resolveChatBackend } from "../../src/llm/chat-backend.js";
import { isAllowedProviderModel } from "../../src/llm/online-model-allowlist.js";
import { OpenAiCompatLlmClient } from "../../src/llm/openai-compat-llm-client.js";
import { handleAiModelModels, handlePutAiModelSettings } from "../../src/api/v1/praxia/settings/ai-model-handlers.js";
import type { PraxiaHandlerContext } from "../../src/api/v1/praxia/context.js";

const NAME = "Paul Lemarchand";
const CUSTOM = "vendor/Custom-Model-7B";
const KEYS: Record<"scaleway" | "openrouter", string> = {
  scaleway: "0f1e2d3c-4b5a-4968-8776-655443322110",
  openrouter: "sk-or-v1-FAKEFAKEFAKEFAKE0000abcd",
};

afterEach(() => setGlinerDetector(null));

/**
 * Doublure en mémoire du magasin (même contrat que AiModelSettingsStore, un seul cabinet) : le module natif SQLite
 * n'est pas compilé dans ce worktree. Le rangement réel de `unverified` est couvert par le test du magasin.
 */
class MemoryStore implements AiModelSettingsStoreApi {
  private active: Omit<AiModelSettings, "apiKey" | "acks" | "verifiedModels" | "euEndpoint"> | null = null;
  private readonly providers = new Map<OnlineProviderId, ProviderSettings>();

  get(): AiModelSettings | null {
    if (!this.active) return null;
    const p = this.providers.get(this.active.provider);
    return { ...this.active, apiKey: p?.apiKey ?? null, acks: p?.acks ?? [], verifiedModels: p?.verifiedModels ?? [], euEndpoint: p?.euEndpoint ?? false };
  }

  set(args: AiModelSettingsSetArgs): AiModelSettings {
    const prev = this.get();
    const provider = args.providerId ?? prev?.provider ?? "openrouter";
    if (args.apiKey !== undefined) this.setProvider({ cabinet_id: args.cabinet_id, providerId: provider, apiKey: args.apiKey });
    const consentAt = args.consentAt === undefined ? (prev?.consentAt ?? null) : args.consentAt;
    const consentVersion = args.consentAt === undefined ? (prev?.consentVersion ?? null) : args.consentAt ? ONLINE_CONSENT_VERSION : null;
    if (args.mode === "online" && (!this.providers.get(provider)?.apiKey || consentAt === null)) throw new AiModelOnlineRequirementError();
    const modelId = args.modelId ?? prev?.modelId ?? "";
    this.active = { mode: args.mode, provider, modelId, consentAt, consentVersion, updatedAt: new Date().toISOString() };
    return this.get()!;
  }

  getProvider(args: { cabinet_id: string; providerId: OnlineProviderId }): ProviderSettings | null {
    return this.providers.get(args.providerId) ?? null;
  }

  setProvider(args: ProviderSettingsSetArgs): ProviderSettings {
    const prev = this.providers.get(args.providerId);
    const next: ProviderSettings = {
      providerId: args.providerId,
      apiKey: args.apiKey === undefined ? (prev?.apiKey ?? null) : args.apiKey,
      acks: [...(args.acks ?? prev?.acks ?? [])],
      verifiedModels: [...(args.verifiedModels ?? prev?.verifiedModels ?? [])],
      euEndpoint: args.euEndpoint ?? prev?.euEndpoint ?? false,
      updatedAt: new Date().toISOString(),
    };
    this.providers.set(args.providerId, next);
    return next;
  }
}

function ctxWithStore() {
  const store = new MemoryStore();
  // Contexte réduit (le gabarit commun ouvre une base SQLite) : identité du poste hôte, audit, magasin.
  const ctx = {
    auth: { verifyBearer: (t: string | null) => Promise.resolve(t === "valid-token" ? { userId: 42, cabinetId: "cab-1" } : null) },
    audit: { log: vi.fn(() => Promise.resolve()) },
    aiModelSettings: store,
  } as unknown as PraxiaHandlerContext;
  return { ctx, store };
}

const allAcks = (providerId: OnlineProviderId) => missingAcks(providerId, []);

const fakeGliner: GlinerDetector = {
  detect(text: string): Promise<PiiEntity[]> {
    const out: PiiEntity[] = [];
    for (let i = text.indexOf(NAME); i >= 0; i = text.indexOf(NAME, i + 1)) {
      out.push({ type: "person_name", method: "gliner", start: i, end: i + NAME.length, value: NAME, confidence: 0.99 });
    }
    return Promise.resolve(out);
  },
};

describe("liste blanche — modèle personnalisé non vérifié", () => {
  const unverified = [{ id: CUSTOM, contextTokens: null, unverified: true as const }];

  it("permis chez chaque fournisseur, OpenRouter compris, une fois retenu par l'utilisateur", () => {
    for (const p of ["openrouter", "mistral", "scaleway", "ovhcloud", "openai"] as const) {
      expect(isAllowedProviderModel(p, CUSTOM, unverified)).toBe(true);
      expect(isAllowedProviderModel(p, CUSTOM, [])).toBe(false);
    }
  });

  it("recherche web intégrée ou routage automatique : refusés même s'ils sont rangés", () => {
    const bad = [{ id: "openrouter/auto", contextTokens: null, unverified: true as const }];
    expect(isAllowedProviderModel("openrouter", "openrouter/auto", bad)).toBe(false);
  });
});

describe("POST /v1/settings/ai-model/models — modèle personnalisé", () => {
  it.each(["openrouter", "scaleway"] as const)("%s : accepté hors liste, marqué unverified, rangé, sans appel réseau", async (providerId) => {
    const { ctx, store } = ctxWithStore();
    store.setProvider({ cabinet_id: "cab-1", providerId, apiKey: KEYS[providerId] });
    const f = vi.fn();
    const r = await handleAiModelModels({ providerId, customModelId: ` ${CUSTOM} ` }, "valid-token", ctx, f);
    expect(r).toMatchObject({ ok: true, body: { ok: true } });
    if (!r.ok || !r.body.ok) throw new Error("refusé");
    expect(r.body.models.find((m) => m.id === CUSTOM)).toMatchObject({ id: CUSTOM, origin: "unverified" });
    expect(store.getProvider({ cabinet_id: "cab-1", providerId })?.verifiedModels).toContainEqual({ id: CUSTOM, contextTokens: null, unverified: true });
    expect(f).not.toHaveBeenCalled();
  });

  it("identifiant interdit : refus, rien n'est rangé", async () => {
    const { ctx, store } = ctxWithStore();
    const r = await handleAiModelModels({ providerId: "openrouter", customModelId: "openrouter/auto" }, "valid-token", ctx, vi.fn());
    expect(r).toMatchObject({ ok: true, body: { ok: false, reason: "forbidden" } });
    expect(store.getProvider({ cabinet_id: "cab-1", providerId: "openrouter" })?.verifiedModels ?? []).toEqual([]);
  });

  it("rafraîchir la liste du fournisseur garde le modèle personnalisé", async () => {
    const { ctx, store } = ctxWithStore();
    store.setProvider({ cabinet_id: "cab-1", providerId: "scaleway", apiKey: KEYS.scaleway });
    await handleAiModelModels({ providerId: "scaleway", customModelId: CUSTOM }, "valid-token", ctx, vi.fn());
    const f = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ data: [{ id: "listed-model" }] }), { status: 200 })));
    const r = await handleAiModelModels({ providerId: "scaleway" }, "valid-token", ctx, f);
    if (!r.ok || !r.body.ok) throw new Error("refusé");
    expect(r.body.models.map((m) => [m.id, m.origin])).toEqual([
      ["listed-model", "verified"],
      [CUSTOM, "unverified"],
    ]);
  });
});

describe("modèle personnalisé en ligne : activable, et toujours masqué", () => {
  it.each(["openrouter", "scaleway"] as const)("%s : PUT en ligne accepté, moteur en ligne, envoi pseudonymisé", async (providerId) => {
    const { ctx, store } = ctxWithStore();
    store.setProvider({ cabinet_id: "cab-1", providerId, apiKey: KEYS[providerId], acks: allAcks(providerId) });
    await handleAiModelModels({ providerId, customModelId: CUSTOM }, "valid-token", ctx, vi.fn());
    const put = await handlePutAiModelSettings({ mode: "online", providerId, modelId: CUSTOM, consent: true }, "valid-token", ctx);
    expect(put.ok).toBe(true);

    const backend = resolveChatBackend({ cabinet_id: "cab-1", env: {}, store });
    expect(backend).toMatchObject({ kind: "online", providerId, modelId: CUSTOM });
    if (backend.kind !== "online") throw new Error("local");

    setGlinerDetector(fakeGliner);
    const bodies: string[] = [];
    const fetch = vi.fn((_url: string, init?: RequestInit) => {
      bodies.push(typeof init?.body === "string" ? init.body : "");
      return Promise.resolve(
        new Response(
          JSON.stringify({ id: "g", object: "chat.completion", created: 0, model: CUSTOM, choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    });
    const client = new OpenAiCompatLlmClient({ providerId, baseUrl: backend.baseUrl, apiKey: backend.apiKey, modelId: backend.modelId, fetch });
    await client.chat({ model: CUSTOM, messages: [{ role: "user", content: `Bonjour ${NAME}` }] });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(bodies[0]).toContain(CUSTOM);
    expect(bodies[0]).not.toContain(NAME);
  });
});

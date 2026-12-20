// Infomaniak : identifiant de produit (dans l'adresse d'appel). Schémas des réglages, gestionnaires, moteur.
// Aucun appel réel : `fetch` est toujours un faux.
import { describe, expect, it, vi } from "vitest";

import {
  handleAiModelModels,
  handlePutAiModelSettings,
  handlePutProviderSettings,
  handleTestAiModelConnection,
} from "../../../src/api/v1/praxia/settings/ai-model-handlers.js";
import { AiModelSettingsUpdateRequest, ProviderSettingsUpdateRequest } from "../../../src/api/v1/praxia/settings/types.js";
import { resolveChatBackend } from "../../../src/llm/chat-backend.js";
import {
  ONLINE_CONSENT_VERSION,
  type AiModelSettings,
  type AiModelSettingsSetArgs,
  type AiModelSettingsStoreApi,
  type ProviderSettings,
  type ProviderSettingsSetArgs,
} from "../../../src/persistence/ai-model-settings-store.js";
import { makePraxiaCtx } from "../_fixtures.js";

const KEY = "infomaniak-FAKE-TOKEN-0123456789";
const BAD_IDS = ["", " ", " 12", "12 ", "1/../x", "1?x=", "1#", "1/", "0", "012", "-1", "1.5", "1e3", "abc", "1".repeat(13)];

/** Faux store en mémoire, un réglage par fournisseur (même sémantique que le vrai : absent = conservé). */
function withStore() {
  const ctx = makePraxiaCtx();
  const providers = new Map<string, ProviderSettings>();
  let state: AiModelSettings | null = null;
  const current = (): AiModelSettings | null => {
    if (!state) return null;
    const p = providers.get(state.provider);
    return { ...state, apiKey: p?.apiKey ?? null, acks: p?.acks ?? [], verifiedModels: p?.verifiedModels ?? [], productId: p?.productId ?? null };
  };
  const store = {
    get: vi.fn((_a: { cabinet_id: string }) => current()),
    getProvider: vi.fn((a: { cabinet_id: string; providerId: string }) => providers.get(a.providerId) ?? null),
    setProvider: vi.fn((a: ProviderSettingsSetArgs) => {
      const prev = providers.get(a.providerId);
      const next: ProviderSettings = {
        providerId: a.providerId,
        apiKey: a.apiKey === undefined ? (prev?.apiKey ?? null) : a.apiKey,
        acks: [...(a.acks ?? prev?.acks ?? [])],
        verifiedModels: [...(a.verifiedModels ?? prev?.verifiedModels ?? [])],
        euEndpoint: a.euEndpoint ?? prev?.euEndpoint ?? false,
        productId: a.productId === undefined ? (prev?.productId ?? null) : a.productId,
        updatedAt: "2026-11-26T10:00:00.000Z",
      };
      providers.set(a.providerId, next);
      return next;
    }),
    set: vi.fn((a: AiModelSettingsSetArgs): AiModelSettings => {
      state = {
        mode: a.mode,
        provider: a.providerId ?? state?.provider ?? "openrouter",
        modelId: a.modelId ?? state?.modelId ?? "",
        apiKey: null,
        consentAt: a.consentAt === undefined ? (state?.consentAt ?? null) : a.consentAt,
        consentVersion: ONLINE_CONSENT_VERSION,
        updatedAt: "2026-11-26T10:00:00.000Z",
      };
      return current() as AiModelSettings;
    }),
  } satisfies AiModelSettingsStoreApi;
  Object.assign(ctx, { aiModelSettings: store });
  return { ctx, store, providers };
}

describe("schémas : productId", () => {
  it("accepté pour Infomaniak, entier positif en chiffres", () => {
    expect(ProviderSettingsUpdateRequest.safeParse({ providerId: "infomaniak", apiKey: KEY, productId: "66437" }).success).toBe(true);
    expect(AiModelSettingsUpdateRequest.safeParse({ mode: "local", providerId: "infomaniak", productId: "66437" }).success).toBe(true);
  });

  it.each(BAD_IDS)("refusé pour Infomaniak : %j", (productId) => {
    expect(ProviderSettingsUpdateRequest.safeParse({ providerId: "infomaniak", productId }).success).toBe(false);
    expect(AiModelSettingsUpdateRequest.safeParse({ mode: "local", providerId: "infomaniak", productId }).success).toBe(false);
  });

  it("refusé s'il n'est ni un texte ni null (nombre, objet, tableau)", () => {
    for (const productId of [66437, { a: 1 }, ["1"]]) {
      expect(ProviderSettingsUpdateRequest.safeParse({ providerId: "infomaniak", productId }).success).toBe(false);
    }
  });

  it("null : efface l'identifiant (Infomaniak seulement)", () => {
    expect(ProviderSettingsUpdateRequest.safeParse({ providerId: "infomaniak", apiKey: KEY, productId: null }).success).toBe(true);
    expect(AiModelSettingsUpdateRequest.safeParse({ mode: "local", providerId: "infomaniak", productId: null }).success).toBe(true);
    expect(ProviderSettingsUpdateRequest.safeParse({ providerId: "mistral", productId: null }).success).toBe(false);
  });

  it.each(["mistral", "openrouter", "scaleway", "ovhcloud", "openai"])("refusé pour %s (option propre à Infomaniak)", (providerId) => {
    expect(ProviderSettingsUpdateRequest.safeParse({ providerId, productId: "66437" }).success).toBe(false);
    expect(AiModelSettingsUpdateRequest.safeParse({ mode: "local", providerId, productId: "66437" }).success).toBe(false);
  });

  it("sans providerId : refusé avec un motif explicite (providerId exigé avec productId, même Infomaniak déjà actif)", () => {
    const r = AiModelSettingsUpdateRequest.safeParse({ mode: "local", productId: "66437" });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.path.join("."))).toEqual(["providerId"]);
  });
});

describe("gestionnaires : identifiant de produit Infomaniak", () => {
  it("PUT provider : enregistré à côté des autres réglages, renvoyé dans la vue, conservé si absent ensuite", async () => {
    const { ctx, providers } = withStore();
    const r = await handlePutProviderSettings({ providerId: "infomaniak", apiKey: KEY, productId: "66437" }, "valid-token", ctx);
    expect(r).toMatchObject({ ok: true, body: { providerId: "infomaniak", hasKey: true, productId: "66437" } });
    expect(JSON.stringify(r)).not.toContain(KEY);
    await handlePutProviderSettings({ providerId: "infomaniak", acks: ["understood"] }, "valid-token", ctx);
    expect(providers.get("infomaniak")).toMatchObject({ productId: "66437", apiKey: KEY, acks: ["understood"] });
  });

  it("PUT provider : productId null efface l'identifiant enregistré", async () => {
    const { ctx, providers } = withStore();
    await handlePutProviderSettings({ providerId: "infomaniak", apiKey: KEY, productId: "66437" }, "valid-token", ctx);
    const r = await handlePutProviderSettings({ providerId: "infomaniak", apiKey: KEY, productId: null }, "valid-token", ctx);
    expect(r).toMatchObject({ ok: true, body: { productId: null } });
    expect(providers.get("infomaniak")?.productId).toBeNull();
  });

  it("PUT provider : identifiant invalide ⇒ 400 à message fixe, rien n'est écrit", async () => {
    const { ctx, store } = withStore();
    const r = await handlePutProviderSettings({ providerId: "infomaniak", apiKey: KEY, productId: "1/../x" }, "valid-token", ctx);
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(JSON.stringify(r)).not.toContain("1/../x");
    expect(store.setProvider).not.toHaveBeenCalled();
  });

  it("« Tester la connexion » : appelle l'adresse du produit ; sans identifiant ⇒ 400 sans appel réseau", async () => {
    const { ctx } = withStore();
    const fetchFn = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ data: [] }), { status: 200 })));
    await handlePutProviderSettings({ providerId: "infomaniak", apiKey: KEY }, "valid-token", ctx);
    const without = await handleTestAiModelConnection("valid-token", ctx, fetchFn, { providerId: "infomaniak" });
    expect(without).toMatchObject({ ok: false, status: 400 });
    expect(fetchFn).not.toHaveBeenCalled();
    await handlePutProviderSettings({ providerId: "infomaniak", productId: "66437" }, "valid-token", ctx);
    const r = await handleTestAiModelConnection("valid-token", ctx, fetchFn, { providerId: "infomaniak" });
    expect(r).toMatchObject({ ok: true, body: { ok: true, outcome: "ok" } });
    expect((fetchFn.mock.calls[0] as unknown as [string])[0]).toBe("https://api.infomaniak.com/2/ai/66437/openai/v1/models");
  });

  it("liste des modèles : lue à l'adresse du produit ; sans identifiant ⇒ refus clair sans appel réseau", async () => {
    const { ctx } = withStore();
    const fetchFn = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ data: [{ id: "modele-a" }] }), { status: 200 })));
    await handlePutProviderSettings({ providerId: "infomaniak", apiKey: KEY }, "valid-token", ctx);
    const without = await handleAiModelModels({ providerId: "infomaniak" }, "valid-token", ctx, fetchFn);
    expect(without).toMatchObject({ ok: true, body: { ok: false, reason: "no_product_id" } });
    expect(fetchFn).not.toHaveBeenCalled();
    await handlePutProviderSettings({ providerId: "infomaniak", productId: "66437" }, "valid-token", ctx);
    const r = await handleAiModelModels({ providerId: "infomaniak" }, "valid-token", ctx, fetchFn);
    expect(r).toMatchObject({ ok: true, body: { ok: true, models: [{ id: "modele-a", origin: "verified" }] } });
    expect((fetchFn.mock.calls[0] as unknown as [string])[0]).toBe("https://api.infomaniak.com/2/ai/66437/openai/v1/models");
  });

  it("passage en ligne refusé tant que l'identifiant de produit manque", async () => {
    const { ctx } = withStore();
    await handlePutProviderSettings({ providerId: "infomaniak", apiKey: KEY, acks: ["understood"] }, "valid-token", ctx);
    await handleAiModelModels({ providerId: "infomaniak", customModelId: "modele-a" }, "valid-token", ctx);
    const refused = await handlePutAiModelSettings({ mode: "online", providerId: "infomaniak", modelId: "modele-a", consent: true }, "valid-token", ctx);
    expect(refused).toMatchObject({ ok: false, status: 400 });
    const ok = await handlePutAiModelSettings(
      { mode: "online", providerId: "infomaniak", modelId: "modele-a", consent: true, productId: "66437" },
      "valid-token",
      ctx,
    );
    expect(ok).toMatchObject({ ok: true, body: { mode: "online", providerId: "infomaniak" } });
  });
});

describe("moteur : adresse Infomaniak", () => {
  const settings = (over: Partial<AiModelSettings> = {}): AiModelSettings => ({
    mode: "online",
    provider: "infomaniak",
    modelId: "modele-a",
    apiKey: KEY,
    consentAt: "2026-11-26T10:00:00.000Z",
    consentVersion: ONLINE_CONSENT_VERSION,
    acks: ["understood"],
    verifiedModels: [{ id: "modele-a", contextTokens: null }],
    productId: "66437",
    updatedAt: "2026-11-26T10:00:00.000Z",
    ...over,
  });
  const storeWith = (s: AiModelSettings): AiModelSettingsStoreApi => ({
    get: () => s,
    set: () => {
      throw new Error("not used");
    },
  });

  it("en ligne : adresse construite avec l'identifiant de produit", () => {
    const b = resolveChatBackend({ cabinet_id: "c", env: {}, store: storeWith(settings()) });
    expect(b).toMatchObject({ kind: "online", providerId: "infomaniak", baseUrl: "https://api.infomaniak.com/2/ai/66437/openai/v1", modelId: "modele-a" });
  });

  it.each([null, undefined, "", "1/../x", "0", "1?x="])("identifiant absent ou invalide (%j) : moteur local, rien ne part en ligne", (productId) => {
    const b = resolveChatBackend({ cabinet_id: "c", env: {}, store: storeWith(settings({ productId: productId as never })) });
    expect(b.kind).toBe("local");
  });
});

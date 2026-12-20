import { describe, expect, it, vi } from "vitest";

import {
  handleGetAiModelSettings,
  handlePutAiModelSettings,
  handleTestAiModelConnection,
} from "../../../src/api/v1/praxia/settings/ai-model-handlers.js";
import {
  AiModelOnlineRequirementError,
  ONLINE_CONSENT_VERSION,
  type AiModelSettings,
  type AiModelSettingsSetArgs,
  type AiModelSettingsStoreApi,
  type ProviderSettings,
  type ProviderSettingsSetArgs,
} from "../../../src/persistence/ai-model-settings-store.js";
import { makePraxiaCtx } from "../_fixtures.js";

const FAKE_KEY = "sk-or-v1-FAKEFAKEFAKEFAKE0000abcd";
/** Cases d'accord OpenRouter cochées (exigées pour le mode en ligne). */
const OPENROUTER_ACKS = ["understood", "openrouter_zdr_only"] as const;

/** ctx + faux store en mémoire qui reproduit la sémantique du vrai store. */
function withStore(initial: AiModelSettings | null = null) {
  const ctx = makePraxiaCtx();
  let state = initial ? { acks: [...OPENROUTER_ACKS], ...initial } : initial;
  // Réglage par fournisseur (OpenRouter seul ici) : clé et cases écrites par setProvider.
  let provider: ProviderSettings | null = null;
  const store = {
    get: vi.fn((_args: { cabinet_id: string }) => state),
    getProvider: vi.fn((_args: { cabinet_id: string; providerId: string }) => provider),
    setProvider: vi.fn((args: ProviderSettingsSetArgs) => {
      provider = {
        providerId: args.providerId,
        apiKey: args.apiKey === undefined ? (provider?.apiKey ?? state?.apiKey ?? null) : args.apiKey,
        acks: [...(args.acks ?? provider?.acks ?? state?.acks ?? [])],
        verifiedModels: [...(args.verifiedModels ?? provider?.verifiedModels ?? [])],
        euEndpoint: args.euEndpoint ?? provider?.euEndpoint ?? false,
        updatedAt: "2026-11-14T10:00:00.000Z",
      };
      return provider;
    }),
    set: vi.fn((args: AiModelSettingsSetArgs) => {
      const apiKey = args.apiKey === undefined ? (provider?.apiKey ?? state?.apiKey ?? null) : args.apiKey;
      const consentAt = args.consentAt === undefined ? (state?.consentAt ?? null) : args.consentAt;
      const consentVersion =
        args.consentAt === undefined ? (state?.consentVersion ?? null) : args.consentAt ? ONLINE_CONSENT_VERSION : null;
      if (args.mode === "online" && (!apiKey || !consentAt || consentVersion !== ONLINE_CONSENT_VERSION)) {
        throw new AiModelOnlineRequirementError();
      }
      state = {
        mode: args.mode,
        provider: "openrouter",
        modelId: args.modelId ?? state?.modelId ?? "qwen/qwen3.8-27b",
        apiKey,
        consentAt,
        consentVersion,
        acks: provider?.acks ?? state?.acks ?? [...OPENROUTER_ACKS],
        contextLimit: args.contextLimit === undefined ? (state?.contextLimit ?? null) : args.contextLimit,
        updatedAt: "2026-11-14T10:00:00.000Z",
      };
      return state;
    }),
  } satisfies AiModelSettingsStoreApi;
  Object.assign(ctx, { aiModelSettings: store });
  return { ctx, store, state: () => state };
}

describe("réglage « Contexte »", () => {
  const saved = (over: Partial<AiModelSettings> = {}): AiModelSettings => ({
    mode: "online",
    provider: "openrouter",
    modelId: "qwen/qwen4-35b-a3b",
    apiKey: FAKE_KEY,
    consentAt: "2026-11-14T10:00:00.000Z",
    consentVersion: ONLINE_CONSENT_VERSION,
    updatedAt: "2026-11-14T10:00:00.000Z",
    ...over,
  });

  it("PUT : valeur réduite enregistrée, puis null = retour en Auto ; absent = conservé", async () => {
    const { ctx, state } = withStore(saved());
    const r1 = await handlePutAiModelSettings({ mode: "online", contextLimit: 32_768 }, "valid-token", ctx);
    expect(r1.ok && r1.body).toMatchObject({ contextLimit: 32_768, contextWindow: 32_768, contextWindowMax: 500_000 });
    await handlePutAiModelSettings({ mode: "online" }, "valid-token", ctx);
    expect(state()?.contextLimit).toBe(32_768);
    const r3 = await handlePutAiModelSettings({ mode: "online", contextLimit: null }, "valid-token", ctx);
    expect(r3.ok && r3.body).toMatchObject({ contextLimit: null, contextWindow: 500_000 });
  });

  it.each([0, -1, 1.5, 100, "32768"])("PUT : valeur %s refusée", async (contextLimit) => {
    const { ctx } = withStore(saved());
    const r = await handlePutAiModelSettings({ mode: "online", contextLimit }, "valid-token", ctx);
    expect(r.ok).toBe(false);
  });

  it("taille inconnue : contextWindowMax = null, l'interface peut le dire", async () => {
    const { ctx } = withStore(saved({ modelId: "vendor/perso", verifiedModels: [{ id: "vendor/perso", contextTokens: null, unverified: true }] }));
    const r = await handleGetAiModelSettings("valid-token", ctx);
    expect(r.ok && r.body).toMatchObject({ effective: "online", contextWindow: 65_536, contextWindowMax: null });
  });

  it("PUT : fenêtre relue chez le fournisseur APRÈS l'enregistrement, avant de répondre", async () => {
    const { ctx, state } = withStore(saved({ modelId: "qwen/qwen3.8-27b" }));
    const seen: Array<string | undefined> = [];
    Object.assign(ctx, {
      chatLlm: {
        prepareContextWindow: () => {
          seen.push(state()?.modelId);
          return Promise.resolve();
        },
      },
    });
    await handlePutAiModelSettings({ mode: "online", modelId: "qwen/qwen4-35b-a3b" }, "valid-token", ctx);
    expect(seen).toEqual(["qwen/qwen4-35b-a3b"]);
  });

  it("GET : fenêtre relue chez le fournisseur avant de répondre", async () => {
    const { ctx } = withStore(saved());
    const prepareContextWindow = vi.fn(() => Promise.resolve());
    Object.assign(ctx, { chatLlm: { prepareContextWindow } });
    await handleGetAiModelSettings("valid-token", ctx);
    expect(prepareContextWindow).toHaveBeenCalledOnce();
  });
});

describe("handleGetAiModelSettings", () => {
  it("200 + défaut local sans clé quand rien n'est enregistré", async () => {
    const { ctx, store } = withStore();
    const r = await handleGetAiModelSettings("valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body).toMatchObject({
        mode: "local",
        modelId: "qwen/qwen4-35b-a3b",
        hasKey: false,
        keyHint: null,
        consentAt: null,
      });
      expect(r.body.models.map((m) => m.id)).toEqual(["qwen/qwen4-35b-a3b", "qwen/qwen3.8-27b", "qwen/qwen3.6-35b-a3b"]);
    }
    expect(store.get).toHaveBeenCalledWith({ cabinet_id: "cab-1" });
  });

  it("n'expose JAMAIS la clé : seulement hasKey + 4 derniers caractères", async () => {
    const { ctx } = withStore({
      mode: "online",
      provider: "openrouter",
      modelId: "qwen/qwen3.8-27b",
      apiKey: FAKE_KEY,
      consentAt: "2026-11-14T10:00:00.000Z",
      consentVersion: 2,
      updatedAt: "2026-11-14T10:00:00.000Z",
    });
    const r = await handleGetAiModelSettings("valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body).toMatchObject({ mode: "online", hasKey: true, keyHint: "…abcd", effective: "online" });
      expect(JSON.stringify(r.body)).not.toContain(FAKE_KEY);
      expect(JSON.stringify(r.body)).not.toContain("FAKEFAKE");
    }
  });

  it("expose la fenêtre de contexte en ligne seulement (Auto, dernière valeur connue) ; en local rien tant que C7 n'est pas corrigé", async () => {
    vi.stubEnv("PRAXIA_AGENT_NUM_CTX", "");
    vi.stubEnv("OLLAMA_NUM_CTX", "16384");
    try {
      const online = withStore({
        mode: "online",
        provider: "openrouter",
        modelId: "qwen/qwen3.8-27b",
        apiKey: FAKE_KEY,
        consentAt: "2026-11-14T10:00:00.000Z",
        consentVersion: ONLINE_CONSENT_VERSION,
        updatedAt: "2026-11-14T10:00:00.000Z",
      });
      const r1 = await handleGetAiModelSettings("valid-token", online.ctx);
      expect(r1.ok && r1.body).toMatchObject({ effective: "online", contextWindow: 65_536, contextWindowMax: 65_536, contextLimit: null });
      const local = withStore();
      const r2 = await handleGetAiModelSettings("valid-token", local.ctx);
      // En local, le backend ne reçoit pas OLLAMA_NUM_CTX (C7) : sa valeur serait fausse.
      expect(r2.ok && r2.body).toMatchObject({ effective: "local" });
      expect(r2.ok && "contextWindow" in r2.body).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("401 sans token valide", async () => {
    const { ctx } = withStore();
    const r = await handleGetAiModelSettings(null, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("500 si le store est absent", async () => {
    const ctx = makePraxiaCtx();
    Object.assign(ctx, { aiModelSettings: null });
    const r = await handleGetAiModelSettings("valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(500);
  });
});

describe("handlePutAiModelSettings", () => {
  it("active le mode en ligne avec clé + consentement ; la réponse ne contient pas la clé", async () => {
    const { ctx, store } = withStore();
    const r = await handlePutAiModelSettings(
      { mode: "online", modelId: "qwen/qwen3.6-35b-a3b", apiKey: FAKE_KEY, consent: true, acks: [...OPENROUTER_ACKS] },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body).toMatchObject({ mode: "online", modelId: "qwen/qwen3.6-35b-a3b", hasKey: true, keyHint: "…abcd" });
      expect(r.body.consentAt).toEqual(expect.any(String));
      expect(JSON.stringify(r.body)).not.toContain(FAKE_KEY);
    }
    // Cases envoyées : clé et cases rangées dans le réglage du fournisseur, puis passage en ligne.
    expect(store.setProvider.mock.calls[0]?.[0]).toMatchObject({ cabinet_id: "cab-1", providerId: "openrouter", apiKey: FAKE_KEY });
    expect(store.set.mock.calls[0]?.[0]).toMatchObject({ cabinet_id: "cab-1", mode: "online" });
  });

  it("400 : passage en ligne sans consentement", async () => {
    const { ctx } = withStore();
    const r = await handlePutAiModelSettings({ mode: "online", apiKey: FAKE_KEY }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("400 : passage en ligne sans clé", async () => {
    const { ctx } = withStore();
    const r = await handlePutAiModelSettings({ mode: "online", consent: true }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it.each<[unknown, string]>([
    [{ mode: "online", apiKey: "pplx-123456789012345678", consent: true }, "clé d'un autre format"], // gitleaks:allow
    [{ mode: "local", apiKey: "sk-or-1" }, "clé trop courte"],
    [{ mode: "local", modelId: "openai/gpt-5" }, "modèle hors liste blanche"],
    [{ mode: "local", baseUrl: "https://evil.example/v1" }, "URL libre refusée (hôte figé)"],
    [{ mode: "cloud" }, "mode inconnu"],
  ])("400 : %o (%s)", async (body, _label) => {
    const { ctx, store } = withStore();
    const r = await handlePutAiModelSettings(body, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
    expect(store.set).not.toHaveBeenCalled();
  });

  it("le message d'erreur 400 ne renvoie jamais la clé saisie", async () => {
    const { ctx } = withStore();
    const r = await handlePutAiModelSettings({ mode: "online", apiKey: "sk-or-v1-<script>FAKE0000000" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("FAKE0000000");
  });

  it("Supprimer la clé : null efface et repasse en local", async () => {
    const { ctx, state } = withStore({
      mode: "online",
      provider: "openrouter",
      modelId: "qwen/qwen3.8-27b",
      apiKey: FAKE_KEY,
      consentAt: "2026-11-14T10:00:00.000Z",
      consentVersion: 2,
      updatedAt: "2026-11-14T10:00:00.000Z",
    });
    const r = await handlePutAiModelSettings({ mode: "local", apiKey: null }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    expect(state()?.apiKey).toBeNull();
    if (r.ok) expect(r.body).toMatchObject({ mode: "local", hasKey: false, effective: "local" });
  });

  it("clé absente du corps : la clé existante est conservée", async () => {
    const { ctx, state } = withStore({
      mode: "local",
      provider: "openrouter",
      modelId: "qwen/qwen3.8-27b",
      apiKey: FAKE_KEY,
      consentAt: null,
      consentVersion: null,
      updatedAt: "2026-11-14T10:00:00.000Z",
    });
    const r = await handlePutAiModelSettings({ mode: "online", consent: true }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    expect(state()?.apiKey).toBe(FAKE_KEY);
  });
});

describe("I-1 : consentement d'une version antérieure du texte", () => {
  const outdated: AiModelSettings = {
    mode: "online",
    provider: "openrouter",
    modelId: "qwen/qwen3.8-27b",
    apiKey: FAKE_KEY,
    consentAt: "2026-01-01T10:00:00.000Z",
    consentVersion: null,
    updatedAt: "2026-01-01T10:00:00.000Z",
  };

  it("GET : non consenti (consentAt null), signalé à redemander, moteur effectif local", async () => {
    const { ctx } = withStore(outdated);
    const r = await handleGetAiModelSettings("valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body).toMatchObject({ consentAt: null, consentOutdated: true, effective: "local" });
  });

  it("PUT consent: true : nouvel horodatage et version courante", async () => {
    const { ctx, state } = withStore(outdated);
    const r = await handlePutAiModelSettings({ mode: "online", consent: true }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    expect(state()?.consentAt).not.toBe("2026-01-01T10:00:00.000Z");
    expect(state()?.consentVersion).toBe(ONLINE_CONSENT_VERSION);
    if (r.ok) expect(r.body).toMatchObject({ consentOutdated: false, effective: "online" });
  });

  it("PUT sans consent : refus de rester en ligne (400)", async () => {
    const { ctx } = withStore(outdated);
    const r = await handlePutAiModelSettings({ mode: "online" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });
});

describe("handleTestAiModelConnection", () => {
  const stored: AiModelSettings = {
    mode: "local",
    provider: "openrouter",
    modelId: "qwen/qwen3.8-27b",
    apiKey: FAKE_KEY,
    consentAt: null,
    consentVersion: null,
    updatedAt: "2026-11-14T10:00:00.000Z",
  };

  it("appelle UNIQUEMENT https://openrouter.ai/api/v1/key avec la clé stockée", async () => {
    const { ctx } = withStore(stored);
    const fetchMock = vi.fn((_url: string, _init?: RequestInit) =>
      Promise.resolve(new Response(JSON.stringify({ data: { label: "x" } }), { status: 200 })),
    );
    const r = await handleTestAiModelConnection("valid-token", ctx, fetchMock);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body).toEqual({ ok: true, outcome: "ok", message: "Connexion réussie à OpenRouter." });
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://openrouter.ai/api/v1/key");
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
  });

  it("clé refusée → message français, sans la clé", async () => {
    const { ctx } = withStore(stored);
    const r = await handleTestAiModelConnection("valid-token", ctx, () =>
      Promise.resolve(new Response("{}", { status: 401 })),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body.ok).toBe(false);
      expect(r.body.message).toMatch(/clé/i);
      expect(JSON.stringify(r.body)).not.toContain(FAKE_KEY);
    }
  });

  it("réseau coupé → message français", async () => {
    const { ctx } = withStore(stored);
    const r = await handleTestAiModelConnection("valid-token", ctx, () => Promise.reject(new TypeError("fetch failed")));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body.ok).toBe(false);
      expect(r.body.message).toMatch(/injoignable/i);
    }
  });

  it("400 sans clé enregistrée (aucun appel réseau)", async () => {
    const { ctx } = withStore();
    const fetchMock = vi.fn();
    const r = await handleTestAiModelConnection("valid-token", ctx, fetchMock);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

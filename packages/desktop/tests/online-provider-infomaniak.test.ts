// Infomaniak — IPC des fournisseurs en ligne : identifiant de produit (dans l'adresse d'appel).
// Fetch simulé : aucun appel réseau réel. La clé n'est jamais renvoyée ni journalisée.
import { afterEach, describe, expect, it, vi } from "vitest";

import { ONLINE_PROVIDER_CHANNELS, registerOnlineProviderIpc } from "../electron/online-provider-ipc";

const KEY = "infomaniak-FAKE-TOKEN-0123456789";
const TOKEN = "bridge-token";
const C = ONLINE_PROVIDER_CHANNELS;

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
}

/** `products` : réponse de GET /1/ai (forme documentée) ; "down" : réseau coupé. */
function setup(opts: { ready?: boolean; products?: unknown; lookupStatus?: number } = {}) {
  let ready = opts.ready ?? false;
  const handlers = new Map<string, Handler>();
  const ipc = {
    handle: vi.fn((channel: string, h: Handler) => {
      handlers.set(channel, h);
    }),
  };
  const invoke = (channel: string, ...args: unknown[]) => Promise.resolve().then(() => handlers.get(channel)!({}, ...args));
  const backendFetch = vi.fn((url: string, init?: RequestInit) => {
    if (url.endsWith("/v1/settings/ai-model/provider")) {
      const body = JSON.parse(init!.body as string) as { providerId: string; apiKey?: string | null; productId?: string | null };
      // Comme le backend : absent → conservé (66437) ; null → effacé.
      const productId = body.productId === undefined ? "66437" : body.productId;
      return json({ providerId: body.providerId, hasKey: true, keyHint: "…6789", acks: [], acksComplete: false, euEndpoint: false, productId, models: [] });
    }
    if (url.endsWith("/v1/settings/ai-model/test")) return json({ ok: true, outcome: "ok", message: "Connexion réussie à Infomaniak." });
    if (url.endsWith("/v1/settings/ai-model/models")) return json({ ok: true, models: [] });
    return json({ mode: "local", providerId: "openrouter", providers: [] });
  });
  const providerFetch = vi.fn((url: string, _init?: RequestInit) => {
    if (url === "https://api.infomaniak.com/1/ai") {
      if (opts.products === "down") return Promise.reject(new Error("réseau"));
      return json(opts.products ?? { result: "success", data: [] }, opts.lookupStatus ?? 200);
    }
    return json({ data: [{ id: "modele-a" }] });
  });
  const api = registerOnlineProviderIpc(ipc, { backend: () => (ready ? { port: 4567, token: TOKEN } : null), backendFetch, providerFetch });
  return { invoke, api, backendFetch, providerFetch, setReady: (v: boolean) => (ready = v) };
}

const one = { result: "success", data: [{ product_name: "LLM API", product_id: 88353, account_name: "Cabinet", status: "ok" }] };
const two = { result: "success", data: [{ product_name: "A", product_id: 88353, account_name: "Cabinet" }, { product_name: "B", product_id: 66437, account_name: "Cabinet" }] };

afterEach(() => vi.restoreAllMocks());

describe("Infomaniak : identifiant de produit saisi", () => {
  it("avant le coffre : clé et identifiant gardés en mémoire du principal, puis versés ensemble au backend", async () => {
    const { invoke, api, backendFetch, providerFetch, setReady } = setup();
    const r = await invoke(C.setKey, { providerId: "infomaniak", apiKey: KEY, productId: "66437" });
    expect(r).toEqual({ providerId: "infomaniak", hasKey: true, keyHint: "…6789", staged: true, productId: "66437" });
    // Identifiant fourni : aucune recherche des produits du compte.
    expect(providerFetch).not.toHaveBeenCalled();
    expect(backendFetch).not.toHaveBeenCalled();
    expect(await invoke(C.list)).toMatchObject({ staged: [{ providerId: "infomaniak", hasKey: true, staged: true, productId: "66437" }] });
    setReady(true);
    expect(await api.flushStaged()).toMatchObject({ flushed: ["infomaniak"], failed: [] });
    expect(JSON.parse(backendFetch.mock.calls[0]![1]!.body as string)).toEqual({ providerId: "infomaniak", apiKey: KEY, productId: "66437" });
    expect(await invoke(C.list)).toMatchObject({ ready: true, staged: [] });
  });

  it("coffre ouvert : « Enregistrer » envoie providerId, clé et identifiant au backend", async () => {
    const { invoke, backendFetch } = setup({ ready: true });
    const r = await invoke(C.setKey, { providerId: "infomaniak", apiKey: KEY, productId: "66437" });
    expect(r).toEqual({ providerId: "infomaniak", hasKey: true, keyHint: "…6789", staged: false, productId: "66437" });
    expect(backendFetch.mock.calls[0]![0]).toBe("http://127.0.0.1:4567/v1/settings/ai-model/provider");
    expect(JSON.parse(backendFetch.mock.calls[0]![1]!.body as string)).toEqual({ providerId: "infomaniak", apiKey: KEY, productId: "66437" });
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it("identifiant seul (clé déjà enregistrée) : envoyé sans clé", async () => {
    const { invoke, backendFetch } = setup({ ready: true });
    await invoke(C.setKey, { providerId: "infomaniak", productId: "88353" });
    expect(JSON.parse(backendFetch.mock.calls[0]![1]!.body as string)).toEqual({ providerId: "infomaniak", productId: "88353" });
  });

  it.each(["", " ", " 12", "1/../x", "1?x=", "1#", "0", "012", "-1", "1.5", "abc", "1".repeat(13), 66437, null, {}])(
    "identifiant invalide refusé (%j) : rien gardé, rien envoyé, message sans la valeur ni la clé",
    async (productId) => {
      const { invoke, backendFetch, providerFetch } = setup({ ready: true });
      const err = await invoke(C.setKey, { providerId: "infomaniak", apiKey: KEY, productId }).then(
        () => null,
        (e: Error) => e,
      );
      expect(err).toBeInstanceOf(Error);
      expect(err!.message).not.toContain(KEY);
      if (typeof productId === "string" && productId.length > 3) expect(err!.message).not.toContain(productId);
      expect(backendFetch).not.toHaveBeenCalled();
      expect(providerFetch).not.toHaveBeenCalled();
    },
  );

  it("identifiant de produit refusé pour un autre fournisseur ; ni clé ni identifiant : refusé", async () => {
    const { invoke, backendFetch } = setup({ ready: true });
    await expect(invoke(C.setKey, { providerId: "mistral", apiKey: "mistral-FAKEKEY-0123456789-wxyz", productId: "66437" })).rejects.toThrow(/propre à Infomaniak/);
    await expect(invoke(C.setKey, { providerId: "mistral", productId: "66437" })).rejects.toThrow();
    await expect(invoke(C.setKey, { providerId: "infomaniak" })).rejects.toThrow("Réglage invalide.");
    await expect(invoke(C.setKey, { providerId: "infomaniak", apiKey: KEY, productId: "66437", baseUrl: "https://evil.example" })).rejects.toThrow("Réglage invalide.");
    expect(backendFetch).not.toHaveBeenCalled();
  });
});

describe("Infomaniak : identifiant de produit proposé par GET /1/ai", () => {
  it("clé seule, un seul produit sur le compte : identifiant retenu automatiquement", async () => {
    const { invoke, providerFetch, backendFetch } = setup({ ready: true, products: one });
    const r = await invoke(C.setKey, { providerId: "infomaniak", apiKey: KEY });
    expect(providerFetch).toHaveBeenCalledTimes(1);
    const [url, init] = providerFetch.mock.calls[0]!;
    expect(url).toBe("https://api.infomaniak.com/1/ai");
    expect((init!.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    expect(init!.redirect).toBe("error");
    expect(JSON.parse(backendFetch.mock.calls[0]![1]!.body as string)).toEqual({ providerId: "infomaniak", apiKey: KEY, productId: "88353" });
    expect(r).toMatchObject({ providerId: "infomaniak", hasKey: true, staged: false, productId: "88353", products: [{ productId: "88353", name: "LLM API", account: "Cabinet" }] });
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it("plusieurs produits : aucun choisi d'office, la liste est proposée, la clé est enregistrée", async () => {
    const { invoke, backendFetch } = setup({ ready: true, products: two });
    const r = (await invoke(C.setKey, { providerId: "infomaniak", apiKey: KEY })) as { productId: string | null; products: unknown[] };
    // Nouvelle clé sans identifiant retenu : l'ancien est effacé (sinon 404 peu clair sur l'ancien produit).
    expect(JSON.parse(backendFetch.mock.calls[0]![1]!.body as string)).toEqual({ providerId: "infomaniak", apiKey: KEY, productId: null });
    expect(r.productId).toBeNull();
    expect(r.products).toHaveLength(2);
  });

  it("avant le coffre, nouvelle clé sans produit unique : l'effacement de l'ancien identifiant est versé avec la clé", async () => {
    const { invoke, api, backendFetch, setReady } = setup({ products: two });
    await invoke(C.setKey, { providerId: "infomaniak", apiKey: KEY, productId: "66437" });
    // Nouvelle clé, plusieurs produits : l'identifiant en attente ne vaut plus.
    const r = await invoke(C.setKey, { providerId: "infomaniak", apiKey: KEY });
    expect(r).toMatchObject({ staged: true, productId: null });
    setReady(true);
    await api.flushStaged();
    expect(JSON.parse(backendFetch.mock.calls[0]![1]!.body as string)).toEqual({ providerId: "infomaniak", apiKey: KEY, productId: null });
  });

  it("avant le coffre : changer de fournisseur efface aussi l'identifiant de produit en attente des autres", async () => {
    const { invoke, api, backendFetch, setReady } = setup();
    await invoke(C.setKey, { providerId: "infomaniak", apiKey: KEY, productId: "66437" });
    await invoke(C.setKey, { providerId: "mistral", apiKey: "mistral-FAKEKEY-0123456789-wxyz" });
    const list = (await invoke(C.list)) as { staged: { providerId: string }[] };
    expect(list.staged.map((x) => x.providerId)).toEqual(["mistral"]);
    setReady(true);
    await api.flushStaged();
    const bodies = backendFetch.mock.calls.map((c) => JSON.parse(c[1]!.body as string) as { providerId: string });
    expect(bodies.map((b) => b.providerId)).toEqual(["mistral"]);
  });

  it.each([
    ["réseau coupé", { products: "down" }],
    ["clé refusée", { products: {}, lookupStatus: 401 }],
    ["réponse d'une autre forme", { products: { result: "error", data: "x" } }],
    ["aucun produit", { products: { result: "success", data: [] } }],
  ])("recherche sans résultat (%s) : la clé est gardée, saisie manuelle demandée, jamais d'exception", async (_nom, opts) => {
    const { invoke } = setup({ ready: false, ...(opts as object) });
    const r = await invoke(C.setKey, { providerId: "infomaniak", apiKey: KEY });
    expect(r).toMatchObject({ providerId: "infomaniak", hasKey: true, staged: true, productId: null, products: [] });
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it("aucune recherche de produits pour un fournisseur sans identifiant de produit", async () => {
    const { invoke, providerFetch } = setup({ ready: false });
    const r = await invoke(C.setKey, { providerId: "mistral", apiKey: "mistral-FAKEKEY-0123456789-wxyz" });
    expect(r).toEqual({ providerId: "mistral", hasKey: true, keyHint: "…wxyz", staged: true });
    expect(providerFetch).not.toHaveBeenCalled();
  });
});

describe("Infomaniak : « Tester la connexion » et liste des modèles", () => {
  it("avant le coffre : test et modèles à l'adresse du produit en attente", async () => {
    const { invoke, providerFetch } = setup({ ready: false });
    await invoke(C.setKey, { providerId: "infomaniak", apiKey: KEY, productId: "66437" });
    const t = await invoke(C.testKey, { providerId: "infomaniak" });
    expect(providerFetch.mock.calls[0]![0]).toBe("https://api.infomaniak.com/2/ai/66437/openai/v1/models");
    expect(t).toMatchObject({ ok: true, outcome: "ok" });
    const m = await invoke(C.refreshModels, { providerId: "infomaniak" });
    expect(providerFetch.mock.calls[1]![0]).toBe("https://api.infomaniak.com/2/ai/66437/openai/v1/models");
    expect(m).toMatchObject({ ok: true, models: [{ id: "modele-a", origin: "verified" }] });
    expect(JSON.stringify([t, m])).not.toContain(KEY);
  });

  it("avant le coffre, sans identifiant : message clair, aucun appel vers l'adresse du produit", async () => {
    const { invoke, providerFetch } = setup({ ready: false });
    await invoke(C.setKey, { providerId: "infomaniak", apiKey: KEY });
    providerFetch.mockClear();
    expect(await invoke(C.testKey, { providerId: "infomaniak" })).toMatchObject({ ok: false, outcome: "unknown", message: expect.stringMatching(/identifiant de produit/) });
    expect(await invoke(C.refreshModels, { providerId: "infomaniak" })).toMatchObject({ ok: false, reason: "no_product_id" });
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it("coffre ouvert : « Tester la connexion » envoie providerId au backend (l'identifiant y est déjà rangé)", async () => {
    const { invoke, backendFetch } = setup({ ready: true });
    await invoke(C.testKey, { providerId: "infomaniak" });
    expect(backendFetch.mock.calls[0]![0]).toBe("http://127.0.0.1:4567/v1/settings/ai-model/test");
    expect(JSON.parse(backendFetch.mock.calls[0]![1]!.body as string)).toEqual({ providerId: "infomaniak" });
  });

  it("« Créer une clé » ouvre l'accueil du Manager Infomaniak, adresse choisie par le principal", async () => {
    const opened: string[] = [];
    const handlers = new Map<string, Handler>();
    registerOnlineProviderIpc(
      { handle: (c: string, h: Handler) => void handlers.set(c, h) },
      { backend: () => null, providerFetch: () => json({}), openExternal: async (url) => void opened.push(url) },
    );
    await handlers.get(C.openCreateKey)!({}, { providerId: "infomaniak" });
    expect(opened).toEqual(["https://manager.infomaniak.com/"]);
  });
});

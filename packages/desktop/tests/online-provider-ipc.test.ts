// U7 — IPC des fournisseurs en ligne (processus principal). Fetch simulé : aucun appel réseau réel.
// Clé : jamais journalisée, jamais renvoyée au renderer ; gardée en mémoire du principal avant l'ouverture du coffre,
// puis versée au backend (base chiffrée).
import { afterEach, describe, expect, it, vi } from "vitest";

import { ONLINE_PROVIDER_CHANNELS, registerOnlineProviderIpc } from "../electron/online-provider-ipc";

const KEY = "mistral-FAKEKEY-0123456789-wxyz";
const OPENROUTER_KEY = "sk-or-v1-FAKEFAKEFAKEFAKE0000wxyz";
const OPENAI_KEY = "sk-proj-FAKEFAKEFAKEFAKE0000wxyz";
// Scaleway : clé secrète = UUID (règle de `providerKeyProblem`).
const SCALEWAY_KEY = "0f1e2d3c-4b5a-4968-8776-655443322110"; // gitleaks:allow
const TOKEN = "bridge-token";

type Handler = (event: unknown, ...args: unknown[]) => unknown;

function fakeIpc() {
  const handlers = new Map<string, Handler>();
  return {
    handle: vi.fn((channel: string, h: Handler) => {
      handlers.set(channel, h);
    }),
    invoke: (channel: string, ...args: unknown[]) => Promise.resolve(handlers.get(channel)!({}, ...args)),
    channels: () => [...handlers.keys()],
  };
}

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
}

function setup(opts: { ready?: boolean } = {}) {
  let ready = opts.ready ?? false;
  const ipc = fakeIpc();
  const backendFetch = vi.fn((url: string, init?: RequestInit) => {
    if (url.endsWith("/v1/settings/ai-model/provider")) {
      const body = JSON.parse(init!.body as string) as { providerId: string; apiKey?: string | null };
      return json({ providerId: body.providerId, hasKey: Boolean(body.apiKey), keyHint: body.apiKey ? "…wxyz" : null, acks: [], acksComplete: false, euEndpoint: false, models: [] });
    }
    if (url.endsWith("/v1/settings/ai-model/test")) return json({ ok: true, outcome: "ok", message: "Connexion réussie à Mistral AI." });
    if (url.endsWith("/v1/settings/ai-model")) return json({ mode: "local", providerId: "openrouter", providers: [] });
    return json({}, 404);
  });
  const providerFetch = vi.fn((_url: string, _init?: RequestInit) => json({ data: [] }, 401));
  const api = registerOnlineProviderIpc(ipc, {
    backend: () => (ready ? { port: 4567, token: TOKEN } : null),
    backendFetch,
    providerFetch,
  });
  return { ipc, api, backendFetch, providerFetch, setReady: (v: boolean) => (ready = v) };
}

const consoleSpies = () => ["log", "info", "warn", "error", "debug"].map((m) => vi.spyOn(console, m as "log"));

afterEach(() => vi.restoreAllMocks());

describe("IPC fournisseurs en ligne", () => {
  it("enregistre tous les canaux", () => {
    const { ipc } = setup();
    expect(ipc.channels().sort()).toEqual(Object.values(ONLINE_PROVIDER_CHANNELS).sort());
  });

  it("avant le coffre : clé gardée en mémoire du principal, réponse sans la clé, puis versée au backend", async () => {
    const spies = consoleSpies();
    const { ipc, api, backendFetch, setReady } = setup({ ready: false });
    const r = await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "mistral", apiKey: KEY });
    expect(r).toEqual({ providerId: "mistral", hasKey: true, keyHint: "…wxyz", staged: true });
    expect(backendFetch).not.toHaveBeenCalled();
    const listed = await ipc.invoke(ONLINE_PROVIDER_CHANNELS.list);
    expect(listed).toMatchObject({ ready: false, settings: null, staged: [{ providerId: "mistral", hasKey: true, staged: true }] });
    expect(JSON.stringify([r, listed])).not.toContain(KEY);

    setReady(true);
    expect(await api.flushStaged()).toMatchObject({ flushed: ["mistral"], failed: [] });
    const [url, init] = backendFetch.mock.calls[0]!;
    expect(url).toBe("http://127.0.0.1:4567/v1/settings/ai-model/provider");
    expect(init?.method).toBe("PUT");
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(init!.body as string)).toEqual({ providerId: "mistral", apiKey: KEY });
    // Versée : plus rien en attente.
    expect(await ipc.invoke(ONLINE_PROVIDER_CHANNELS.list)).toMatchObject({ ready: true, staged: [] });
    // Jamais journalisée.
    for (const spy of spies) for (const call of spy.mock.calls) expect(JSON.stringify(call)).not.toContain(KEY);
  });

  it("coffre ouvert : clé envoyée directement au backend, la réponse ne la contient pas", async () => {
    const { ipc, backendFetch } = setup({ ready: true });
    const r = await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "mistral", apiKey: KEY });
    expect(r).toEqual({ providerId: "mistral", hasKey: true, keyHint: "…wxyz", staged: false });
    expect(backendFetch).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it("Tester la clé avant le coffre : appel minimal vers l'URL de la fiche, https, redirect: error ; résultat typé", async () => {
    const { ipc, providerFetch } = setup({ ready: false });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "mistral", apiKey: KEY });
    const r = await ipc.invoke(ONLINE_PROVIDER_CHANNELS.testKey, { providerId: "mistral" });
    expect(providerFetch.mock.calls[0]![0]).toBe("https://api.eu.mistral.ai/v1/models");
    expect(providerFetch.mock.calls[0]![1]?.redirect).toBe("error");
    expect(r).toMatchObject({ ok: false, outcome: "key_refused" });
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it("Tester la clé, coffre ouvert : délégué au backend (clé enregistrée)", async () => {
    const { ipc, backendFetch } = setup({ ready: true });
    const r = await ipc.invoke(ONLINE_PROVIDER_CHANNELS.testKey, { providerId: "mistral" });
    expect(backendFetch.mock.calls[0]![0]).toBe("http://127.0.0.1:4567/v1/settings/ai-model/test");
    expect(r).toEqual({ ok: true, outcome: "ok", message: "Connexion réussie à Mistral AI." });
  });

  it("refuse les arguments hors liste (fournisseur inconnu, clé mal formée, case inconnue)", async () => {
    const { ipc, backendFetch } = setup({ ready: true });
    await expect(ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "anthropic", apiKey: KEY })).rejects.toThrow();
    await expect(ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "mistral", apiKey: "court" })).rejects.toThrow();
    await expect(ipc.invoke(ONLINE_PROVIDER_CHANNELS.setAcks, { providerId: "mistral", acks: ["tout"] })).rejects.toThrow();
    // Champs valides par ailleurs : le refus vient bien de `baseUrl`.
    await expect(
      ipc.invoke(ONLINE_PROVIDER_CHANNELS.select, { mode: "online", providerId: "mistral", modelId: "mistral-small-latest", consent: true, baseUrl: "https://evil.test" }),
    ).rejects.toThrow();
    expect(backendFetch).not.toHaveBeenCalled();
  });

  it("format de clé du fournisseur vérifié dans le principal (même règle que le backend)", async () => {
    const { ipc, backendFetch } = setup({ ready: true });
    // Clé OpenRouter sans le préfixe sk-or- : refusée avant tout appel.
    await expect(ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "openrouter", apiKey: KEY })).rejects.toThrow();
    expect(backendFetch).not.toHaveBeenCalled();
    await expect(ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "openrouter", apiKey: OPENROUTER_KEY })).resolves.toMatchObject({ hasKey: true });
  });

  it("Scaleway, OVHcloud, OpenAI : branchés, clé acceptée, « Tester la clé » vers l'hôte de leur fiche", async () => {
    const { ipc, providerFetch } = setup({ ready: false });
    for (const [providerId, url] of [
      ["scaleway", "https://api.scaleway.ai/v1/models"],
      ["ovhcloud", "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/models"],
      ["openai", "https://api.openai.com/v1/models"],
    ] as const) {
      providerFetch.mockClear();
      await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId, apiKey: providerId === "openai" ? OPENAI_KEY : providerId === "scaleway" ? SCALEWAY_KEY : KEY });
      await ipc.invoke(ONLINE_PROVIDER_CHANNELS.testKey, { providerId });
      expect(providerFetch.mock.calls[0]![0]).toBe(url);
    }
  });

  // Spec #643 : une seule clé en attente dans le principal, celle du fournisseur choisi.
  it("avant le coffre : choisir un autre fournisseur efface la clé en attente du précédent", async () => {
    const { ipc, api, backendFetch, setReady } = setup({ ready: false });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "mistral", apiKey: KEY });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "scaleway", apiKey: SCALEWAY_KEY });
    const listed = (await ipc.invoke(ONLINE_PROVIDER_CHANNELS.list)) as { staged: { providerId: string }[] };
    expect(listed.staged.map((s) => s.providerId)).toEqual(["scaleway"]);
    setReady(true);
    expect(await api.flushStaged()).toMatchObject({ flushed: ["scaleway"], failed: [] });
    const sent = backendFetch.mock.calls.map(([, init]) => JSON.parse((init?.body as string) ?? "{}") as { providerId?: string });
    expect(sent.some((b) => b.providerId === "mistral")).toBe(false);
  });

  it("avant le coffre : les cases d'accord d'un autre fournisseur, sans clé en attente, sont effacées aussi", async () => {
    const { ipc } = setup({ ready: false });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setAcks, { providerId: "mistral", acks: ["understood"] });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "scaleway", apiKey: SCALEWAY_KEY });
    const listed = (await ipc.invoke(ONLINE_PROVIDER_CHANNELS.list)) as { staged: { providerId: string }[] };
    expect(listed.staged.map((s) => s.providerId)).toEqual(["scaleway"]);
  });

  it("une clé en attente n'efface pas un effacement en attente d'un autre fournisseur", async () => {
    const { ipc } = setup({ ready: false });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.clearKey, { providerId: "mistral" });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "scaleway", apiKey: SCALEWAY_KEY });
    const listed = (await ipc.invoke(ONLINE_PROVIDER_CHANNELS.list)) as { staged: { providerId: string; hasKey: boolean }[] };
    expect(listed.staged).toEqual(
      expect.arrayContaining([expect.objectContaining({ providerId: "mistral", hasKey: false }), expect.objectContaining({ providerId: "scaleway", hasKey: true })]),
    );
  });

  it("versement : l'échec d'un fournisseur n'empêche pas les autres, il reste en attente", async () => {
    const { ipc, api, backendFetch, setReady } = setup({ ready: false });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.clearKey, { providerId: "scaleway" });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "mistral", apiKey: KEY });
    setReady(true);
    const ok = backendFetch.getMockImplementation()!;
    backendFetch.mockImplementation((url: string, init?: RequestInit) =>
      (JSON.parse((init?.body as string) ?? "{}") as { providerId?: string }).providerId === "mistral" ? json({ error: { message: "refus" } }, 500) : ok(url, init),
    );
    expect(await api.flushStaged()).toMatchObject({ flushed: ["scaleway"], failed: ["mistral"] });
    expect(await ipc.invoke(ONLINE_PROVIDER_CHANNELS.list)).toMatchObject({ staged: [{ providerId: "mistral", hasKey: true }] });
  });

  it("une erreur ne recopie jamais la clé dans le message", async () => {
    const { ipc } = setup({ ready: false });
    const bad = `${KEY} avec espace`;
    await expect(ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "mistral", apiKey: bad })).rejects.toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("FAKEKEY") as unknown }) as Error,
    );
  });

  it("effacer la clé avant le coffre : effacement en attente, la clé déjà enregistrée est effacée au versement", async () => {
    const { ipc, api, backendFetch, setReady } = setup({ ready: false });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "mistral", apiKey: KEY });
    expect(await ipc.invoke(ONLINE_PROVIDER_CHANNELS.clearKey, { providerId: "mistral" })).toEqual({
      providerId: "mistral",
      hasKey: false,
      keyHint: null,
      staged: true,
    });
    // Plus de clé en mémoire : rien à tester ni à lister chez le fournisseur.
    await expect(ipc.invoke(ONLINE_PROVIDER_CHANNELS.refreshModels, { providerId: "mistral" })).rejects.toThrow("n'a pas encore pu être effacée");
    setReady(true);
    expect(await api.flushStaged()).toMatchObject({ flushed: ["mistral"], failed: [] });
    expect(JSON.parse(backendFetch.mock.calls[0]![1]!.body as string)).toEqual({ providerId: "mistral", apiKey: null });
  });

  it("effacer avant le coffre une clé enregistrée lors d'une session précédente : effacée au versement", async () => {
    const { ipc, api, backendFetch, setReady } = setup({ ready: false });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.clearKey, { providerId: "scaleway" });
    setReady(true);
    expect(await api.flushStaged()).toMatchObject({ flushed: ["scaleway"], failed: [] });
    expect(JSON.parse(backendFetch.mock.calls[0]![1]!.body as string)).toEqual({ providerId: "scaleway", apiKey: null });
  });

  it("liste des modèles avant le coffre : Mistral lue chez le fournisseur avec la clé en attente, sans la clé dans la réponse", async () => {
    const { ipc, providerFetch } = setup({ ready: false });
    providerFetch.mockImplementation(() =>
      json({ data: [{ id: "mistral-small-latest", max_context_length: 131072 }, { id: "mistral-embed" }] }),
    );
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "mistral", apiKey: KEY });
    const r = await ipc.invoke(ONLINE_PROVIDER_CHANNELS.refreshModels, { providerId: "mistral" });
    expect(providerFetch.mock.calls[0]![0]).toBe("https://api.eu.mistral.ai/v1/models");
    expect(r).toEqual({
      ok: true,
      models: [{ id: "mistral-small-latest", label: "mistral-small-latest", contextTokens: 131072, priceTier: null, origin: "verified" }],
    });
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it("liste des modèles avant le coffre : OpenRouter = les 3 modèles figés, aucun appel réseau", async () => {
    const { ipc, providerFetch } = setup({ ready: false });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "openrouter", apiKey: OPENROUTER_KEY });
    const r = (await ipc.invoke(ONLINE_PROVIDER_CHANNELS.refreshModels, { providerId: "openrouter" })) as { ok: true; models: { id: string }[] };
    expect(r.models.map((m) => m.id)).toEqual(["qwen/qwen4-35b-a3b", "qwen/qwen3.8-27b", "qwen/qwen3.6-35b-a3b"]);
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it.each(["mistral", "scaleway", "ovhcloud", "openai", "openrouter"] as const)(
    "modèle personnalisé avant le coffre (%s) : retenu hors liste, marqué unverified, sans appel réseau",
    async (providerId) => {
      const { ipc, providerFetch } = setup({ ready: false });
      expect(await ipc.invoke(ONLINE_PROVIDER_CHANNELS.verifyCustomModel, { providerId, modelId: "vendor/Perso-7B" })).toEqual({
        ok: true,
        models: [{ id: "vendor/Perso-7B", label: "vendor/Perso-7B", contextTokens: null, priceTier: null, origin: "unverified" }],
      });
      expect(providerFetch).not.toHaveBeenCalled();
    },
  );

  it("modèle personnalisé interdit (routage automatique, recherche web) : refusé avant le coffre", async () => {
    const { ipc } = setup({ ready: false });
    expect(await ipc.invoke(ONLINE_PROVIDER_CHANNELS.verifyCustomModel, { providerId: "openrouter", modelId: "openrouter/auto" })).toMatchObject({
      ok: false,
      reason: "forbidden",
    });
  });

  it("liste des modèles avant le coffre sans clé : message clair, aucun appel", async () => {
    const { ipc, providerFetch } = setup({ ready: false });
    expect(await ipc.invoke(ONLINE_PROVIDER_CHANNELS.refreshModels, { providerId: "mistral" })).toEqual({
      ok: false,
      reason: "no_key",
      message: "Enregistrez d'abord une clé Mistral AI.",
    });
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it("format de clé : message propre du fournisseur, sans la clé", async () => {
    const { ipc, backendFetch } = setup({ ready: true });
    await expect(ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "openai", apiKey: KEY })).rejects.toThrow(
      "Une clé OpenAI commence par « sk- ».",
    );
    const longOvh = `eyJhbGciOiJFZERTQSJ9.${"A".repeat(500)}.${"B".repeat(86)}`;
    await expect(ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "ovhcloud", apiKey: longOvh })).resolves.toMatchObject({ hasKey: true });
    expect(backendFetch).toHaveBeenCalledTimes(1);
  });

  it("versement : une valeur mise en attente pendant le versement n'est pas effacée (clé et cases)", async () => {
    const { ipc, api, backendFetch, setReady } = setup({ ready: false });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "mistral", apiKey: KEY });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setAcks, { providerId: "mistral", acks: ["understood"] });
    setReady(true);
    const ok = backendFetch.getMockImplementation()!;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    backendFetch.mockImplementationOnce(async (url: string, init?: RequestInit) => {
      await gate;
      return ok(url, init);
    });
    const flushing = api.flushStaged();
    // Pendant le versement : coffre de nouveau indisponible, nouvelle clé et nouvelles cases mises en attente.
    setReady(false);
    const NEW_KEY = "mistral-NOUVELLE-0123456789-abcd"; // gitleaks:allow
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "mistral", apiKey: NEW_KEY });
    await ipc.invoke(ONLINE_PROVIDER_CHANNELS.setAcks, { providerId: "mistral", acks: ["understood", "mistral_paid_no_training"] });
    release();
    expect(await flushing).toMatchObject({ flushed: ["mistral"], failed: [] });
    expect(await ipc.invoke(ONLINE_PROVIDER_CHANNELS.list)).toMatchObject({ staged: [{ providerId: "mistral", hasKey: true, keyHint: "…abcd", staged: true }] });
    setReady(true);
    backendFetch.mockClear();
    expect(await api.flushStaged()).toMatchObject({ flushed: ["mistral"], failed: [] });
    expect(JSON.parse(backendFetch.mock.calls[0]![1]!.body as string)).toEqual({
      providerId: "mistral",
      apiKey: NEW_KEY,
      acks: ["understood", "mistral_paid_no_training"],
    });
  });

  describe("effacement en attente non versé : aucun envoi en ligne pour ce fournisseur", () => {
    function failingClear(selection: { mode: "local" | "online"; providerId: string }) {
      const t = setup({ ready: false });
      const ok = t.backendFetch.getMockImplementation()!;
      t.backendFetch.mockImplementation((url: string, init?: RequestInit) => {
        if (url.endsWith("/v1/settings/ai-model/provider")) return json({ error: { message: "écriture refusée" } }, 500);
        if (url.endsWith("/v1/settings/ai-model") && (init?.method ?? "GET") === "GET") return json({ ...selection, providers: [] });
        return ok(url, init);
      });
      return t;
    }

    it("échec de l'effacement : fournisseur en `failed`, effacement gardé en attente, moteur repassé en local", async () => {
      const spies = consoleSpies();
      const { ipc, api, backendFetch, setReady } = failingClear({ mode: "online", providerId: "mistral" });
      await ipc.invoke(ONLINE_PROVIDER_CHANNELS.clearKey, { providerId: "mistral" });
      setReady(true);
      expect(await api.flushStaged()).toMatchObject({ flushed: [], failed: ["mistral"] });
      expect(await ipc.invoke(ONLINE_PROVIDER_CHANNELS.list)).toMatchObject({
        staged: [{ providerId: "mistral", hasKey: false, keyHint: null, staged: true }],
      });
      const local = backendFetch.mock.calls.find(([u, i]) => u.endsWith("/v1/settings/ai-model") && i?.method === "PUT");
      expect(JSON.parse(local![1]!.body as string)).toEqual({ mode: "local" });
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    });

    it("tant que l'effacement n'est pas versé : choisir ce fournisseur en ligne est refusé, sans appel", async () => {
      const { ipc, api, backendFetch, setReady } = failingClear({ mode: "local", providerId: "openrouter" });
      await ipc.invoke(ONLINE_PROVIDER_CHANNELS.clearKey, { providerId: "mistral" });
      setReady(true);
      await api.flushStaged();
      backendFetch.mockClear();
      await expect(
        ipc.invoke(ONLINE_PROVIDER_CHANNELS.select, { mode: "online", providerId: "mistral", modelId: "mistral-small-latest", consent: true }),
      ).rejects.toThrow("La clé Mistral AI n'a pas encore pu être effacée : choix refusé. Réessayez.");
      expect(backendFetch).not.toHaveBeenCalled();
      // Un autre fournisseur reste possible.
      await ipc.invoke(ONLINE_PROVIDER_CHANNELS.select, { mode: "online", providerId: "scaleway", modelId: "m", consent: true });
      expect(backendFetch).toHaveBeenCalledTimes(1);
    });

    it("moteur actif sur un autre fournisseur : il n'est pas repassé en local", async () => {
      const { ipc, api, backendFetch, setReady } = failingClear({ mode: "online", providerId: "scaleway" });
      await ipc.invoke(ONLINE_PROVIDER_CHANNELS.clearKey, { providerId: "mistral" });
      setReady(true);
      expect(await api.flushStaged()).toMatchObject({ flushed: [], failed: ["mistral"] });
      expect(backendFetch.mock.calls.some(([u, i]) => u.endsWith("/v1/settings/ai-model") && i?.method === "PUT")).toBe(false);
    });

    it("état du moteur illisible : repassé en local par prudence", async () => {
      const t = failingClear({ mode: "online", providerId: "mistral" });
      const prev = t.backendFetch.getMockImplementation()!;
      t.backendFetch.mockImplementation((url: string, init?: RequestInit) =>
        url.endsWith("/v1/settings/ai-model") && (init?.method ?? "GET") === "GET" ? json({}, 500) : prev(url, init),
      );
      await t.ipc.invoke(ONLINE_PROVIDER_CHANNELS.clearKey, { providerId: "mistral" });
      t.setReady(true);
      expect(await t.api.flushStaged()).toMatchObject({ flushed: [], failed: ["mistral"] });
      expect(t.backendFetch.mock.calls.some(([u, i]) => u.endsWith("/v1/settings/ai-model") && i?.method === "PUT")).toBe(true);
    });

    it("versement réussi au tour suivant : le choix redevient possible", async () => {
      const t = failingClear({ mode: "local", providerId: "openrouter" });
      await t.ipc.invoke(ONLINE_PROVIDER_CHANNELS.clearKey, { providerId: "mistral" });
      t.setReady(true);
      await t.api.flushStaged();
      t.backendFetch.mockImplementation((url: string, init?: RequestInit) =>
        url.endsWith("/v1/settings/ai-model/provider")
          ? json({ providerId: "mistral", hasKey: false, keyHint: null })
          : json({ mode: "online", providerId: "mistral", providers: [] }),
      );
      expect(await t.api.flushStaged()).toMatchObject({ flushed: ["mistral"], failed: [] });
      await expect(
        t.ipc.invoke(ONLINE_PROVIDER_CHANNELS.select, { mode: "online", providerId: "mistral", modelId: "mistral-small-latest", consent: true }),
      ).resolves.toBeDefined();
    });
  });
});

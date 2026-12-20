// Lot (d1) — échecs de versement des clés et effacement non confirmé : fail-closed, visibles, journalisés sans la clé.
// Fetch simulé : aucun appel réseau réel. Le fichier d'intention vit dans un dossier temporaire.
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  flushFailureLogLine,
  ONLINE_PROVIDER_CHANNELS,
  openAllowedCreateKeyUrl,
  registerOnlineProviderIpc,
  type PendingClearStore,
} from "../electron/online-provider-ipc";
import { createPendingClearStore, pendingClearPath } from "../electron/online-provider-pending";

const KEY = "mistral-FAKEKEY-0123456789-wxyz";
const TOKEN = "bridge-token";
type Handler = (event: unknown, ...args: unknown[]) => unknown;

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
}

function memoryStore(initial: string[] = []): PendingClearStore & { ids: string[] } {
  const s = {
    ids: [...initial],
    load: () => [...s.ids] as never,
    save: (ids: readonly string[]) => {
      s.ids = [...ids];
    },
  };
  return s;
}

function setup(opts: { ready?: boolean; providerPut?: "ok" | "fail"; store?: ReturnType<typeof memoryStore> } = {}) {
  let ready = opts.ready ?? false;
  let providerPut = opts.providerPut ?? "ok";
  const handlers = new Map<string, Handler>();
  const ipc = { handle: (c: string, h: Handler) => void handlers.set(c, h) };
  const invoke = (c: string, ...a: unknown[]) => Promise.resolve(handlers.get(c)!({}, ...a));
  const backendFetch = vi.fn((url: string, init?: RequestInit) => {
    if (url.endsWith("/v1/settings/ai-model/provider")) {
      if (providerPut === "fail") return json({ error: { message: "écriture refusée" } }, 500);
      const body = JSON.parse(init!.body as string) as { providerId: string; apiKey?: string | null };
      return json({ providerId: body.providerId, hasKey: Boolean(body.apiKey), keyHint: body.apiKey ? "…wxyz" : null });
    }
    if (url.endsWith("/v1/settings/ai-model")) {
      return json({ mode: "local", providerId: "mistral", providers: [{ providerId: "mistral", hasKey: true }] });
    }
    return json({}, 404);
  });
  const providerFetch = vi.fn(() => json({ data: [] }));
  const openExternal = vi.fn(async (_url: string): Promise<"opened" | "canceled" | "refused"> => "opened");
  const store = opts.store ?? memoryStore();
  const api = registerOnlineProviderIpc(ipc, {
    backend: () => (ready ? { port: 4567, token: TOKEN } : null),
    backendFetch,
    providerFetch,
    pendingClear: store,
    openExternal,
  });
  return {
    api,
    invoke,
    backendFetch,
    providerFetch,
    openExternal,
    store,
    setReady: (v: boolean) => (ready = v),
    setProviderPut: (v: "ok" | "fail") => (providerPut = v),
  };
}

afterEach(() => vi.restoreAllMocks());

describe("effacement non confirmé : fournisseur interdit pendant la session", () => {
  it("coffre ouvert, effacement en échec : refus clair, intention persistée, échec visible avec « clé encore présente »", async () => {
    const t = setup({ ready: true, providerPut: "fail" });
    await expect(t.invoke(ONLINE_PROVIDER_CHANNELS.clearKey, { providerId: "mistral" })).rejects.toThrow(
      "La clé de Mistral AI n'a pas pu être effacée : clé encore présente.",
    );
    expect(t.store.ids).toEqual(["mistral"]);
    const listed = (await t.invoke(ONLINE_PROVIDER_CHANNELS.list)) as { failures: unknown };
    expect(listed.failures).toEqual([{ providerId: "mistral", kind: "clear", keyPresent: true }]);
  });

  it("tant que l'effacement n'est pas confirmé : aucun envoi vers ce fournisseur (choix, test, modèles), aucun appel", async () => {
    const t = setup({ ready: true, providerPut: "fail" });
    await t.invoke(ONLINE_PROVIDER_CHANNELS.clearKey, { providerId: "mistral" }).catch(() => undefined);
    t.backendFetch.mockClear();
    await expect(
      t.invoke(ONLINE_PROVIDER_CHANNELS.select, { mode: "online", providerId: "mistral", modelId: "mistral-small-latest", consent: true }),
    ).rejects.toThrow();
    await expect(t.invoke(ONLINE_PROVIDER_CHANNELS.testKey, { providerId: "mistral" })).rejects.toThrow();
    await expect(t.invoke(ONLINE_PROVIDER_CHANNELS.refreshModels, { providerId: "mistral" })).rejects.toThrow();
    await expect(t.invoke(ONLINE_PROVIDER_CHANNELS.verifyCustomModel, { providerId: "mistral", modelId: "m-1" })).rejects.toThrow();
    expect(t.backendFetch).not.toHaveBeenCalled();
    expect(t.providerFetch).not.toHaveBeenCalled();
  });

  it("Réessayer : versement réussi, échec et intention retirés, le choix redevient possible", async () => {
    const t = setup({ ready: true, providerPut: "fail" });
    await t.invoke(ONLINE_PROVIDER_CHANNELS.clearKey, { providerId: "mistral" }).catch(() => undefined);
    t.setProviderPut("ok");
    expect(await t.invoke(ONLINE_PROVIDER_CHANNELS.retry)).toMatchObject({ flushed: ["mistral"], failed: [] });
    expect(t.store.ids).toEqual([]);
    expect(((await t.invoke(ONLINE_PROVIDER_CHANNELS.list)) as { failures: unknown[] }).failures).toEqual([]);
    await expect(
      t.invoke(ONLINE_PROVIDER_CHANNELS.select, { mode: "online", providerId: "mistral", modelId: "mistral-small-latest", consent: true }),
    ).resolves.toBeDefined();
  });

  it("redémarrage : intention relue, même blocage et même message avant tout versement", async () => {
    const t = setup({ ready: false, store: memoryStore(["scaleway"]) });
    expect(((await t.invoke(ONLINE_PROVIDER_CHANNELS.list)) as { failures: unknown }).failures).toEqual([
      { providerId: "scaleway", kind: "clear", keyPresent: true },
    ]);
    await expect(
      t.invoke(ONLINE_PROVIDER_CHANNELS.select, { mode: "online", providerId: "scaleway", modelId: "m", consent: true }),
    ).rejects.toThrow();
    // Versement au démarrage du backend : l'effacement est retenté puis confirmé.
    t.setReady(true);
    expect(await t.api.flushStaged()).toMatchObject({ flushed: ["scaleway"], failed: [] });
    expect(t.store.ids).toEqual([]);
  });

  it("une nouvelle clé enregistrée remplace l'ancienne : l'intention d'effacement est levée", async () => {
    const t = setup({ ready: true, store: memoryStore(["mistral"]) });
    await t.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "mistral", apiKey: KEY });
    expect(t.store.ids).toEqual([]);
  });

  it("versement d'une clé en échec : échec « save » visible, la clé jamais renvoyée", async () => {
    const t = setup({ ready: false });
    await t.invoke(ONLINE_PROVIDER_CHANNELS.setKey, { providerId: "mistral", apiKey: KEY });
    t.setReady(true);
    t.setProviderPut("fail");
    const r = await t.api.flushStaged();
    expect(r).toMatchObject({ flushed: [], failed: ["mistral"], errors: [{ providerId: "mistral", kind: "save", code: "http_500" }] });
    const listed = await t.invoke(ONLINE_PROVIDER_CHANNELS.list);
    expect((listed as { failures: unknown }).failures).toEqual([{ providerId: "mistral", kind: "save", keyPresent: true }]);
    expect(JSON.stringify([r, listed])).not.toContain(KEY);
  });
});

describe("journal d'un versement en échec", () => {
  it("seulement l'identifiant du fournisseur et le code d'erreur", () => {
    const line = flushFailureLogLine({
      flushed: [],
      failed: ["mistral", "openai"],
      errors: [
        { providerId: "mistral", kind: "clear", code: "http_500" },
        { providerId: "openai", kind: "save", code: "network" },
      ],
    });
    expect(line).toBe("[online-provider] versement en échec : mistral (clear, http_500), openai (save, network)\n");
    expect(flushFailureLogLine({ flushed: ["mistral"], failed: [], errors: [] })).toBeNull();
  });
});

describe("« Créer une clé » : lien de la fiche, hôte de la liste fixe seulement", () => {
  it("ouvre la page de la fiche dans le navigateur du système", async () => {
    const t = setup();
    expect(await t.invoke(ONLINE_PROVIDER_CHANNELS.openCreateKey, { providerId: "openai" })).toEqual({ opened: true });
    expect(t.openExternal).toHaveBeenCalledWith("https://platform.openai.com/api-keys");
  });

  it("renvoie le vrai résultat de l'ouverture : confirmation refusée ou lien refusé", async () => {
    const t = setup();
    t.openExternal.mockResolvedValueOnce("canceled");
    expect(await t.invoke(ONLINE_PROVIDER_CHANNELS.openCreateKey, { providerId: "openai" })).toEqual({ opened: false, reason: "canceled" });
    t.openExternal.mockResolvedValueOnce("refused");
    expect(await t.invoke(ONLINE_PROVIDER_CHANNELS.openCreateKey, { providerId: "openai" })).toEqual({ opened: false, reason: "refused" });
  });

  it("fournisseur inconnu ou URL passée par le renderer : refusé", async () => {
    const t = setup();
    await expect(t.invoke(ONLINE_PROVIDER_CHANNELS.openCreateKey, { providerId: "anthropic" })).rejects.toThrow();
    await expect(t.invoke(ONLINE_PROVIDER_CHANNELS.openCreateKey, { providerId: "openai", url: "https://evil.example" })).rejects.toThrow();
    expect(t.openExternal).not.toHaveBeenCalled();
  });

  it("garde : une URL https hors liste n'est jamais ouverte", async () => {
    const open = vi.fn(async (_url: string) => "opened" as const);
    for (const url of ["https://evil.example/keys", "http://console.mistral.ai/api-keys", "https://console.mistral.ai.evil.example/", "https://user@platform.openai.com/"]) {
      expect(await openAllowedCreateKeyUrl(url, open)).toBe("refused");
    }
    expect(open).not.toHaveBeenCalled();
    expect(await openAllowedCreateKeyUrl("https://console.mistral.ai/api-keys", open)).toBe("opened");
  });
});

describe("fichier d'intention d'effacement (userData, mode 600, sans clé)", () => {
  let dir = "";
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  it("écrit en 600, relit, et ne contient que des identifiants", () => {
    dir = mkdtempSync(join(tmpdir(), "praxia-pending-"));
    const store = createPendingClearStore(dir);
    expect(store.load()).toEqual([]);
    store.save(["mistral", "openai"]);
    expect(statSync(pendingClearPath(dir)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(pendingClearPath(dir), "utf8"))).toEqual({ version: 1, pendingClear: ["mistral", "openai"] });
    expect(createPendingClearStore(dir).load()).toEqual(["mistral", "openai"]);
  });

  it("fichier illisible : tous les fournisseurs restent interdits (fail-closed)", () => {
    dir = mkdtempSync(join(tmpdir(), "praxia-pending-"));
    writeFileSync(pendingClearPath(dir), "{pas du json", { mode: 0o600 });
    expect(createPendingClearStore(dir).load()).toEqual(["mistral", "openrouter", "scaleway", "ovhcloud", "infomaniak", "openai"]);
  });
});

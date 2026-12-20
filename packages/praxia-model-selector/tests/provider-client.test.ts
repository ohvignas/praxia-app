import { describe, expect, it, vi } from "vitest";
import { acceptCustomModel, listProviderModels, listZeroRetentionHosts, MAX_PROVIDER_RESPONSE_BYTES, testProviderKey } from "../src/provider-client.js";

const KEY = "mk-SECRET-0123456789abcdef"; // gitleaks:allow

function fakeFetch(status: number, body: unknown = {}) {
  return vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

describe("testProviderKey — Mistral", () => {
  it("appelle l'URL de la fiche en https, redirect:error, clé en en-tête seulement", async () => {
    const f = fakeFetch(200, { data: [] });
    const r = await testProviderKey({ providerId: "mistral", apiKey: KEY, fetch: f });
    expect(r).toEqual({ outcome: "ok", message: "Connexion réussie à Mistral AI." });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://api.eu.mistral.ai/v1/models");
    expect(init?.redirect).toBe("error");
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.stringify(r)).not.toContain(KEY);
  });

  it.each([
    [401, "key_refused"],
    [403, "key_refused"],
    [402, "quota"],
    [429, "quota"],
    [500, "unknown"],
  ] as const)("HTTP %i → %s, message français sans la clé", async (status, outcome) => {
    const r = await testProviderKey({ providerId: "mistral", apiKey: KEY, fetch: fakeFetch(status) });
    expect(r.outcome).toBe(outcome);
    expect(r.message).toMatch(/Mistral AI/);
    expect(r.message).not.toContain(KEY);
  });

  it("réseau coupé → network", async () => {
    const f = vi.fn(() => Promise.reject(new TypeError("fetch failed")));
    const r = await testProviderKey({ providerId: "mistral", apiKey: KEY, fetch: f });
    expect(r.outcome).toBe("network");
    expect(r.message).toMatch(/injoignable/);
  });

  it("fournisseur inconnu : refus, aucun appel", async () => {
    const f = fakeFetch(200);
    await expect(testProviderKey({ providerId: "anthropic" as never, apiKey: KEY, fetch: f })).rejects.toThrow(/fournisseur inconnu/);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("listProviderModels — Mistral", () => {
  it("lit /models, garde les modèles de conversation à outils, écarte embeddings et modèles sans outils", async () => {
    const f = fakeFetch(200, {
      data: [
        { id: "mistral-small-latest", max_context_length: 131072, capabilities: { completion_chat: true, function_calling: true } },
        { id: "mistral-embed", capabilities: { completion_chat: false, function_calling: false } },
        { id: "no-tools", capabilities: { completion_chat: true, function_calling: false } },
      ],
    });
    const r = await listProviderModels({ providerId: "mistral", apiKey: KEY, fetch: f });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.models).toEqual([{ id: "mistral-small-latest", contextTokens: 131072 }]);
  });

  it("échec de la clé : résultat typé, pas d'exception", async () => {
    const r = await listProviderModels({ providerId: "mistral", apiKey: KEY, fetch: fakeFetch(401) });
    expect(r).toMatchObject({ ok: false, result: { outcome: "key_refused" } });
  });
});

describe("acceptCustomModel — modèle hors liste, non vérifié par Praxia", () => {
  it("accepte un identifiant hors liste, marqué unverified, sans appel réseau, pour chaque fournisseur", () => {
    for (const providerId of ["mistral", "scaleway", "ovhcloud", "openai", "openrouter"] as const) {
      expect(acceptCustomModel(providerId, "  vendor/Model-7B-Instruct_v0.3  ")).toEqual({
        ok: true,
        model: { id: "vendor/Model-7B-Instruct_v0.3", contextTokens: null, unverified: true },
      });
    }
  });

  it("refuse la recherche web intégrée, le routage automatique et un identifiant mal formé", () => {
    for (const id of ["x-search-preview", "openrouter/auto", "qwen/qwen3:online", "@preset/x", "a b", "m\u0000", ""]) {
      expect(acceptCustomModel("openrouter", id)).toMatchObject({ ok: false, reason: "forbidden" });
    }
  });
});

// M3 (relecture de sécurité de #653) : la réponse de /models est lue chez un tiers ; sa taille est bornée.
describe("liste des modèles : réponse bornée à 2 Mo", () => {
  const KEY = "mistral-FAKEKEY-0123456789-wxyz";
  const LIMIT = 2 * 1024 * 1024;
  /** Réponse JSON valide d'environ `bytes` octets (un seul modèle au nom très long). */
  const bodyOf = (bytes: number) => JSON.stringify({ data: [{ id: "modele-a" }], pad: "x".repeat(Math.max(0, bytes - 40)) });
  const streamOf = (text: string, chunk = 64 * 1024) => {
    const bytes = new TextEncoder().encode(text);
    let at = 0;
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (at >= bytes.length) return controller.close();
        controller.enqueue(bytes.slice(at, at + chunk));
        at += chunk;
        pulled = at;
      },
    });
    return { stream, pulled: () => pulled };
  };

  it("exporte la limite : 2 Mo", () => {
    expect(MAX_PROVIDER_RESPONSE_BYTES).toBe(LIMIT);
  });

  it("réponse sous la limite : lue normalement", async () => {
    const r = await listProviderModels({ providerId: "mistral", apiKey: KEY, fetch: () => Promise.resolve(new Response(bodyOf(LIMIT - 1024))) });
    expect(r).toEqual({ ok: true, models: [{ id: "modele-a", contextTokens: null }] });
  });

  it("Content-Length au-dessus de la limite : refusée sans lire le corps", async () => {
    const { stream, pulled } = streamOf(bodyOf(LIMIT * 3));
    const res = new Response(stream, { headers: { "content-length": String(LIMIT + 1) } });
    const r = await listProviderModels({ providerId: "mistral", apiKey: KEY, fetch: () => Promise.resolve(res) });
    expect(r).toMatchObject({ ok: false, result: { outcome: "unknown" } });
    expect(r.ok ? "" : r.result.message).toMatch(/trop volumineuse/);
    expect(pulled()).toBeLessThanOrEqual(64 * 1024);
  });

  it("corps au-dessus de la limite sans Content-Length (ou menteur) : lecture coupée à la limite, refusée", async () => {
    for (const headers of [{}, { "content-length": "100" }] as Array<Record<string, string>>) {
      const { stream, pulled } = streamOf(bodyOf(LIMIT * 4));
      const r = await listProviderModels({ providerId: "mistral", apiKey: KEY, fetch: () => Promise.resolve(new Response(stream, { headers })) });
      expect(r).toMatchObject({ ok: false, result: { outcome: "unknown" } });
      expect(r.ok ? "" : r.result.message).toMatch(/trop volumineuse/);
      // La lecture s'arrête peu après la limite : le reste n'est jamais tiré.
      expect(pulled()).toBeLessThan(LIMIT + 256 * 1024);
    }
  });

  it("le message ne contient ni la clé ni un extrait de la réponse", async () => {
    const r = await listProviderModels({ providerId: "mistral", apiKey: KEY, fetch: () => Promise.resolve(new Response("SECRET".repeat(LIMIT / 4))) });
    expect(JSON.stringify(r)).not.toContain(KEY);
    expect(JSON.stringify(r)).not.toContain("SECRET");
  });
});


describe("listZeroRetentionHosts — fenêtres des hébergeurs sans conservation (OpenRouter)", () => {
  const host = (tag: string, context_length: number, extra: Record<string, unknown> = {}) => ({
    model_id: "qwen/qwen4-35b-a3b", tag, context_length, max_prompt_tokens: null, supported_parameters: ["tools"], service_tier: null, status: 0, ...extra,
  });

  it("liste publique de la fiche, SANS clé, redirect:error ; point d'accès européen respecté", async () => {
    const f = fakeFetch(200, { data: [host("makora/fp4", 1_048_576), host("venice/fp8", 500_000)] });
    const r = await listZeroRetentionHosts({ fetch: f });
    expect(r?.get("qwen/qwen4-35b-a3b")).toEqual([
      { tag: "makora/fp4", contextTokens: 1_048_576, usable: true },
      { tag: "venice/fp8", contextTokens: 500_000, usable: true },
    ]);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://openrouter.ai/api/v1/endpoints/zdr");
    expect(init?.redirect).toBe("error");
    expect(init?.headers).not.toHaveProperty("Authorization");
    await listZeroRetentionHosts({ fetch: f, euEndpoint: true });
    expect(f.mock.calls[1]![0]).toBe("https://eu.openrouter.ai/api/v1/endpoints/zdr");
  });

  it("sans outils, en panne ou à palier de service : non utilisable ; max_prompt_tokens borne la fenêtre", async () => {
    const f = fakeFetch(200, {
      data: [
        host("a", 9000, { supported_parameters: [] }),
        host("b", 9000, { status: -2 }),
        host("c/flex", 9000, { service_tier: "flex" }),
        host("d", 9000, { max_prompt_tokens: 7000 }),
        host("p/priority", 9000, { service_tier: "priority" }),
        host("e", 9000, { max_prompt_tokens: 1 }),
        host("minuscule", 900),
        host("absurde", 1e15),
        { model_id: "qwen/qwen4-35b-a3b", tag: "sans-taille" },
      ],
    });
    expect((await listZeroRetentionHosts({ fetch: f }))?.get("qwen/qwen4-35b-a3b")).toEqual([
      { tag: "a", contextTokens: 9000, usable: false },
      { tag: "b", contextTokens: 9000, usable: false },
      { tag: "c/flex", contextTokens: 9000, usable: false },
      { tag: "d", contextTokens: 7000, usable: true },
      { tag: "p/priority", contextTokens: 9000, usable: false },
      { tag: "e", contextTokens: 9000, usable: true },
      // Taille invraisemblable ou absente : connu, mais jamais compté ni imposé.
      { tag: "minuscule", contextTokens: 0, usable: false },
      { tag: "absurde", contextTokens: 0, usable: false },
      { tag: "sans-taille", contextTokens: 0, usable: false },
    ]);
  });

  it("réseau coupé, erreur HTTP ou réponse illisible → null", async () => {
    expect(await listZeroRetentionHosts({ fetch: () => Promise.reject(new TypeError("fetch failed")) })).toBeNull();
    expect(await listZeroRetentionHosts({ fetch: fakeFetch(500) })).toBeNull();
    expect(await listZeroRetentionHosts({ fetch: fakeFetch(200, { autre: 1 }) })).toBeNull();
  });
});

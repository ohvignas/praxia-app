// Infomaniak (Suisse) : API compatible OpenAI dont l'adresse contient un identifiant de produit propre au compte.
// Doc lue le 2026-11-26 : https://developer.infomaniak.com/docs/api (routes /2/ai/{product_id}/openai/v1/… et /1/ai).
// Aucun appel réel : `fetch` est toujours un faux.
import { describe, expect, it, vi } from "vitest";
import {
  CREATE_KEY_HOSTS,
  isAllowedCreateKeyUrl,
  listProviderModels,
  lookupProviderProducts,
  MAX_PROVIDER_RESPONSE_BYTES,
  missingAcks,
  ONLINE_PROVIDER_IDS,
  onlineProviderForBaseUrl,
  productIdProblem,
  PROVIDER_CHOICE_ORDER,
  providerBaseUrl,
  providerKeyProblem,
  providerSheet,
  staticModelsFor,
  testProviderKey,
} from "../src/index.js";

const KEY = "infomaniak-FAKE-TOKEN-0123456789";

describe("fiche infomaniak", () => {
  it("identifiant à source unique, placé après OVHcloud dans l'ordre d'affichage", () => {
    expect(ONLINE_PROVIDER_IDS).toContain("infomaniak");
    const order = [...PROVIDER_CHOICE_ORDER];
    expect(order.indexOf("infomaniak")).toBe(order.indexOf("ovhcloud") + 1);
  });

  it("hôte imposé api.infomaniak.com, identifiant de produit exigé, seule la case « J'ai compris »", () => {
    const s = providerSheet("infomaniak");
    expect(s).toMatchObject({ id: "infomaniak", displayName: "Infomaniak", host: "api.infomaniak.com", euBaseUrl: null, keyTestPath: "/models" });
    expect(s.productId).toEqual({
      baseUrlTemplate: "https://api.infomaniak.com/2/ai/{product_id}/openai/v1",
      lookupUrl: "https://api.infomaniak.com/1/ai",
    });
    expect(s.policy).toEqual({ headers: {} });
    expect(missingAcks("infomaniak", [])).toEqual(["understood"]);
    for (const id of ONLINE_PROVIDER_IDS) if (id !== "infomaniak") expect(providerSheet(id).productId).toBeNull();
  });

  it("lieu « Suisse » et conservation sourcés, sans recommandation", () => {
    const s = providerSheet("infomaniak");
    expect(s.location).toEqual({ label: "Suisse", source: "https://www.infomaniak.com/en/hosting/ai-services", readAt: "2026-11-26" });
    expect(s.privacy.source).toBe("https://www.infomaniak.com/en/hosting/ai-services");
    expect(s.privacy.retention).toMatch(/^Selon ses conditions, /);
    expect(s.privacy.unknown).toEqual([]);
    expect(s.recommended).toBe(false);
  });

  it("« Créer une clé » : accueil du Manager (chemin exact non vérifié), hôte ajouté à la liste", () => {
    const s = providerSheet("infomaniak");
    expect(s.createKey).toEqual({ url: "https://manager.infomaniak.com/", path: "Manager Infomaniak, rubrique API" });
    expect(CREATE_KEY_HOSTS).toContain("manager.infomaniak.com");
    expect(isAllowedCreateKeyUrl(s.createKey.url)).toBe(true);
    expect(isAllowedCreateKeyUrl("https://manager.infomaniak.com.evil.example/")).toBe(false);
  });

  it("aucun modèle écrit d'avance : table vide, liste par /models seulement", () => {
    expect(staticModelsFor("infomaniak")).toMatchObject({ models: [], defaultModelId: null });
  });

  it("clé : longueur minimale seulement (format non documenté)", () => {
    expect(providerKeyProblem("infomaniak", KEY)).toBeNull();
    expect(providerKeyProblem("infomaniak", "court")).toMatch(/de 20 à/);
    expect(providerKeyProblem("infomaniak", `${KEY} x`)).toMatch(/caractère non permis/);
  });
});

describe("identifiant de produit", () => {
  it.each(["1", "66437", "88353", "999999999999"])("accepté : %s", (id) => {
    expect(productIdProblem("infomaniak", id)).toBeNull();
    expect(providerBaseUrl("infomaniak", { productId: id })).toBe(`https://api.infomaniak.com/2/ai/${id}/openai/v1`);
  });

  it.each([
    ["chaîne vide", ""],
    ["espaces seuls", "   "],
    ["espace devant", " 12"],
    ["espace derrière", "12 "],
    ["espace au milieu", "1 2"],
    ["remontée de chemin", "1/../x"],
    ["requête", "1?x="],
    ["fragment", "1#"],
    ["barre oblique", "1/"],
    ["barre codée", "1%2F2"],
    ["point", "1.5"],
    ["signe", "-1"],
    ["plus", "+1"],
    ["zéro", "0"],
    ["zéro devant", "012"],
    ["hexadécimal", "0x10"],
    ["exposant", "1e3"],
    ["lettres", "abc"],
    ["chiffres non ASCII", "١٢٣"],
    ["saut de ligne", "1\n2"],
    ["très grand nombre", "1".repeat(13)],
    ["très grand nombre (300 chiffres)", "9".repeat(300)],
  ])("refusé : %s", (_nom, id) => {
    expect(productIdProblem("infomaniak", id)).toMatch(/identifiant de produit/i);
    expect(() => providerBaseUrl("infomaniak", { productId: id })).toThrow(/identifiant de produit/i);
  });

  it.each([undefined, null, 66437, 1.5, {}, ["1"], true])("refusé : valeur non textuelle %j", (id) => {
    expect(productIdProblem("infomaniak", id)).toMatch(/identifiant de produit/i);
    expect(() => providerBaseUrl("infomaniak", { productId: id as never })).toThrow(/identifiant de produit/i);
  });

  it("le message de refus ne recopie pas la valeur saisie", () => {
    expect(productIdProblem("infomaniak", "1/../secret")).not.toContain("secret");
  });

  it("fournisseur sans identifiant de produit : adresse de la fiche ; un identifiant fourni est refusé", () => {
    expect(providerBaseUrl("scaleway")).toBe("https://api.scaleway.ai/v1");
    expect(providerBaseUrl("mistral")).toBe("https://api.eu.mistral.ai/v1");
    expect(providerBaseUrl("openrouter", { euEndpoint: true })).toBe("https://eu.openrouter.ai/api/v1");
    expect(providerBaseUrl("openrouter")).toBe("https://openrouter.ai/api/v1");
    expect(productIdProblem("scaleway", "12")).toMatch(/propre à Infomaniak/);
    expect(() => providerBaseUrl("scaleway", { productId: "12" })).toThrow(/propre à Infomaniak/);
  });

  it("onlineProviderForBaseUrl reconnaît l'adresse construite, pas une adresse voisine", () => {
    expect(onlineProviderForBaseUrl("https://api.infomaniak.com/2/ai/66437/openai/v1")).toBe("infomaniak");
    expect(onlineProviderForBaseUrl("https://api.infomaniak.com/2/ai/66437/openai/v1/")).toBe("infomaniak");
    for (const url of [
      "https://api.infomaniak.com/2/ai/abc/openai/v1",
      "https://api.infomaniak.com/2/ai/66437/openai/v2",
      "https://api.infomaniak.com/2/ai/66437/../1/openai/v1/x",
      "https://api.infomaniak.com/1/ai",
      "https://api.infomaniak.com.evil.example/2/ai/66437/openai/v1",
      "http://api.infomaniak.com/2/ai/66437/openai/v1",
    ]) {
      expect(onlineProviderForBaseUrl(url), url).toBe("unverified");
    }
  });
});

describe("appels minimaux (faux fetch)", () => {
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

  it("« Tester la clé » appelle /models à l'adresse du produit, clé en en-tête seulement", async () => {
    const fetch = vi.fn(() => Promise.resolve(ok({ data: [] })));
    const r = await testProviderKey({ providerId: "infomaniak", apiKey: KEY, productId: "66437", fetch });
    expect(r.outcome).toBe("ok");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.infomaniak.com/2/ai/66437/openai/v1/models");
    expect(url).not.toContain(KEY);
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    expect(init.redirect).toBe("error");
  });

  it("sans identifiant de produit, ou invalide : aucun appel réseau", async () => {
    const fetch = vi.fn(() => Promise.resolve(ok({ data: [] })));
    await expect(testProviderKey({ providerId: "infomaniak", apiKey: KEY, fetch })).rejects.toThrow(/identifiant de produit/i);
    await expect(listProviderModels({ providerId: "infomaniak", apiKey: KEY, productId: "1/../x", fetch })).rejects.toThrow(/identifiant de produit/i);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("liste des modèles par /models", async () => {
    const fetch = vi.fn(() => Promise.resolve(ok({ data: [{ id: "modele-a" }, { id: "whisper-x" }, { id: "modele-a" }] })));
    const r = await listProviderModels({ providerId: "infomaniak", apiKey: KEY, productId: "66437", fetch });
    expect(r).toEqual({ ok: true, models: [{ id: "modele-a", contextTokens: null }] });
  });

  it("produits du compte par GET /1/ai (forme documentée) : identifiants valides seulement", async () => {
    const fetch = vi.fn(() =>
      Promise.resolve(
        ok({
        result: "success",
        data: [
          { product_name: "LLM API", product_id: 88353, account_name: "My organization", status: "ok" },
          { product_name: "Autre", product_id: "12/../x", account_name: "x", status: "ok" },
          { product_name: 5, product_id: 66437 },
          { product_id: -3 },
          "bruit",
        ],
        }),
      ),
    );
    const r = await lookupProviderProducts({ providerId: "infomaniak", apiKey: KEY, fetch });
    expect(r).toEqual({
      ok: true,
      products: [
        { productId: "88353", name: "LLM API", account: "My organization" },
        { productId: "66437", name: null, account: null },
      ],
    });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.infomaniak.com/1/ai");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    expect(init.redirect).toBe("error");
  });

  it("GET /1/ai : clé refusée, réponse illisible, réseau coupé → échec clair, jamais d'exception", async () => {
    const refused = await lookupProviderProducts({ providerId: "infomaniak", apiKey: KEY, fetch: () => Promise.resolve(new Response("{}", { status: 401 })) });
    expect(refused).toMatchObject({ ok: false, result: { outcome: "key_refused" } });
    const garbled = await lookupProviderProducts({ providerId: "infomaniak", apiKey: KEY, fetch: () => Promise.resolve(new Response("pas du json", { status: 200 })) });
    expect(garbled).toMatchObject({ ok: false, result: { outcome: "unknown" } });
    const wrongShape = await lookupProviderProducts({ providerId: "infomaniak", apiKey: KEY, fetch: () => Promise.resolve(ok({ result: "error", data: "x" })) });
    expect(wrongShape).toMatchObject({ ok: false, result: { outcome: "unknown" } });
    const down = await lookupProviderProducts({
      providerId: "infomaniak",
      apiKey: KEY,
      fetch: () => Promise.reject(new Error("réseau")),
    });
    expect(down).toMatchObject({ ok: false, result: { outcome: "network" } });
  });

  it("GET /1/ai : réponse au-dessus de 2 Mo refusée (même borne que la liste des modèles)", async () => {
    const huge = JSON.stringify({ result: "success", data: [{ product_id: 88353 }], pad: "x".repeat(MAX_PROVIDER_RESPONSE_BYTES) });
    const r = await lookupProviderProducts({ providerId: "infomaniak", apiKey: KEY, fetch: () => Promise.resolve(new Response(huge)) });
    expect(r).toMatchObject({ ok: false, result: { outcome: "unknown" } });
  });

  it("recherche de produits refusée pour un fournisseur sans identifiant de produit, sans appel réseau", async () => {
    const fetch = vi.fn(() => Promise.resolve(ok({})));
    await expect(lookupProviderProducts({ providerId: "scaleway", apiKey: KEY, fetch })).rejects.toThrow(/propre à Infomaniak/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

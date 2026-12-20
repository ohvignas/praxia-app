// Moteur 1 : liste fixe des hôtes du modèle en ligne, liée au fournisseur actif (jamais déduit de l'URL).
// Tout hôte hors de la liste de CE fournisseur est refusé AVANT l'envoi (aucun appel réseau, aucun
// masquage). Fichier isolé : n'importe ni la base ni better-sqlite3, pour tourner sans le binding natif.
import { ONLINE_PROVIDER_IDS, ONLINE_PROVIDERS, type OnlineProviderId, type OnlineProviderRef } from "@praxia/model-selector";
import { describe, expect, it, vi } from "vitest";
import {
  ONLINE_LLM_HOSTS,
  OnlinePseudonymizationError,
  withPseudonymizedFetch,
} from "../../src/llm/online-pseudonymizer.js";

const body = JSON.stringify({ model: "m", messages: [{ role: "user", content: "Bonjour" }] });

async function reasonFor(providerId: OnlineProviderRef, url: string): Promise<string> {
  const inner = vi.fn(() => Promise.resolve(new Response("{}", { status: 200 })));
  // Détecteur absent : un hôte autorisé passe la barrière d'hôte puis bute sur le détecteur.
  const fetchFn = withPseudonymizedFetch(providerId, inner, {
    detectorInstalled: () => false,
    detectorStatus: () => ({ state: "missing" }) as never,
  });
  const err = await fetchFn(url, { method: "POST", body }).then(
    () => null,
    (e: unknown) => e,
  );
  expect(inner).not.toHaveBeenCalled();
  expect(err).toBeInstanceOf(OnlinePseudonymizationError);
  return (err as OnlinePseudonymizationError).reason;
}

describe("liste fixe des hôtes du modèle en ligne", () => {
  it("déclarée fournisseur par fournisseur, sans joker", () => {
    expect(ONLINE_LLM_HOSTS).toEqual({
      mistral: ["api.eu.mistral.ai"],
      openrouter: ["openrouter.ai", "eu.openrouter.ai"],
      scaleway: ["api.scaleway.ai"],
      ovhcloud: ["oai.endpoints.kepler.ai.cloud.ovh.net"],
      infomaniak: ["api.infomaniak.com"],
      openai: ["api.openai.com"],
    });
    for (const host of Object.values(ONLINE_LLM_HOSTS).flat()) expect(host).not.toMatch(/[*?]/);
  });

  it.each([
    "https://evil.example/v1/chat/completions",
    "https://api.mistral.ai/v1/chat/completions", // hors UE : pas dans la liste
    "https://api.eu.mistral.ai.evil.example/v1/chat/completions",
    "https://sub.mistral.ai/v1/chat/completions",
    "http://api.eu.mistral.ai/v1/chat/completions", // clé en clair : refusé
    "https://api.eu.mistral.ai:8443/v1/chat/completions",
    "https://127.0.0.1:11434/v1/chat/completions",
    "pas une url",
    "https://api.eu.mistral.ai./v1/chat/completions", // point final
    "https://user@api.eu.mistral.ai/v1/chat/completions",
    "https://[::1]/v1/chat/completions",
    "https://api.eu.mistrаl.ai/v1/chat/completions", // « а » cyrillique (IDN sosie)
    "https://xn--api.eu.mistrl-ehj.ai/v1/chat/completions", // punycode sosie
    "https://api%2eeu.mistral.ai/v1/chat/completions", // %2e
    "https://evil.com\\@api.eu.mistral.ai/v1/chat/completions", // antislash
  ])("Mistral : refuse %s avant tout envoi", async (url) => {
    expect(await reasonFor("mistral", url)).toBe("host_not_allowed");
  });

  it.each([
    "https://xopenrouter.ai/api/v1/chat/completions",
    "https://sub.openrouter.ai/api/v1/chat/completions",
    "https://openrouter.ai:8443/api/v1/chat/completions",
    "https://openrouter.ai./api/v1/chat/completions",
  ])("OpenRouter : refuse %s avant tout envoi", async (url) => {
    expect(await reasonFor("openrouter", url)).toBe("host_not_allowed");
  });

  it("hôte lié au fournisseur : Mistral vers openrouter.ai, OpenRouter vers api.eu.mistral.ai ⇒ refus", async () => {
    expect(await reasonFor("mistral", "https://openrouter.ai/api/v1/chat/completions")).toBe("host_not_allowed");
    expect(await reasonFor("mistral", "https://eu.openrouter.ai/api/v1/chat/completions")).toBe("host_not_allowed");
    expect(await reasonFor("openrouter", "https://api.eu.mistral.ai/v1/chat/completions")).toBe("host_not_allowed");
  });

  it("fournisseur non vérifié : aucun hôte, même ceux de la liste", async () => {
    expect(await reasonFor("unverified", "https://api.eu.mistral.ai/v1/chat/completions")).toBe("host_not_allowed");
    expect(await reasonFor("unverified", "https://openrouter.ai/api/v1/chat/completions")).toBe("host_not_allowed");
  });

  it.each([
    ["mistral", "https://api.eu.mistral.ai/v1/chat/completions"],
    ["mistral", "https://API.EU.MISTRAL.AI/v1/chat/completions"],
    ["openrouter", "https://openrouter.ai/api/v1/chat/completions"],
    ["openrouter", "https://eu.openrouter.ai/api/v1/chat/completions"],
  ] as const)("%s : laisse passer %s jusqu'au masquage (refusé ici faute de détecteur)", async (providerId, url) => {
    expect(await reasonFor(providerId, url)).toBe("detector_missing");
  });
});

/** Adresse de conversation d'un hôte. */
const chatUrl = (host: string) => `https://${host}/v1/chat/completions`;

describe("hôtes par fournisseur : chaque fiche, et elle seule", () => {
  it("la liste fixe porte exactement les hôtes de la fiche (baseUrl, euBaseUrl)", () => {
    for (const id of ONLINE_PROVIDER_IDS) {
      const sheet = ONLINE_PROVIDERS[id];
      const expected = [new URL(sheet.baseUrl).host, ...(sheet.euBaseUrl ? [new URL(sheet.euBaseUrl).host] : [])];
      expect([...ONLINE_LLM_HOSTS[id]].sort()).toEqual(expected.sort());
    }
  });

  const pairs = ONLINE_PROVIDER_IDS.flatMap((id) =>
    ONLINE_PROVIDER_IDS.filter((other) => other !== id).flatMap((other) =>
      ONLINE_LLM_HOSTS[other].map((host) => [id, other, host] as [OnlineProviderId, OnlineProviderId, string]),
    ),
  );

  it.each(pairs)("%s : refuse l'hôte de %s (%s) avant tout envoi", async (id, _other, host) => {
    expect(await reasonFor(id, chatUrl(host))).toBe("host_not_allowed");
  });

  it.each([
    ["scaleway", "https://scaleway.ai/v1/chat/completions"],
    ["scaleway", "https://api.scaleway.ai.evil.example/v1/chat/completions"],
    ["scaleway", "http://api.scaleway.ai/v1/chat/completions"],
    ["ovhcloud", "https://endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions"],
    ["ovhcloud", "https://x.oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions"],
    ["ovhcloud", "https://oai.endpoints.kepler.ai.cloud.ovh.net:8443/v1/chat/completions"],
    ["infomaniak", "https://infomaniak.com/2/ai/66437/openai/v1/chat/completions"],
    ["infomaniak", "https://api.infomaniak.com.evil.example/2/ai/66437/openai/v1/chat/completions"],
    ["infomaniak", "https://manager.infomaniak.com/2/ai/66437/openai/v1/chat/completions"],
    ["infomaniak", "https://x.api.infomaniak.com/2/ai/66437/openai/v1/chat/completions"],
    ["infomaniak", "http://api.infomaniak.com/2/ai/66437/openai/v1/chat/completions"],
    ["infomaniak", "https://api.infomaniak.com:8443/2/ai/66437/openai/v1/chat/completions"],
    ["infomaniak", "https://user@api.infomaniak.com/2/ai/66437/openai/v1/chat/completions"],
    ["openai", "https://openai.com/v1/chat/completions"],
    ["openai", "https://api.openai.com./v1/chat/completions"],
    ["openai", "https://user@api.openai.com/v1/chat/completions"],
  ] as const)("%s : refuse %s avant tout envoi", async (id, url) => {
    expect(await reasonFor(id, url)).toBe("host_not_allowed");
  });

  it("infomaniak : son hôte passe la barrière d'hôte à l'adresse du produit, puis bute sur le détecteur absent", async () => {
    expect(await reasonFor("infomaniak", "https://api.infomaniak.com/2/ai/66437/openai/v1/chat/completions")).toBe("detector_missing");
  });

  it.each(ONLINE_PROVIDER_IDS)("%s : détecteur absent sur son propre hôte ⇒ rien n'est envoyé", async (id) => {
    expect(await reasonFor(id, chatUrl(ONLINE_LLM_HOSTS[id][0]))).toBe("detector_missing");
  });
});

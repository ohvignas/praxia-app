import { describe, expect, it } from "vitest";
import {
  ONLINE_PROVIDERS,
  PROVIDER_CHOICE_ORDER,
  locationLabelOf,
  missingAcks,
  onlineProviderForBaseUrl,
  onlineProviderPolicy,
  providerChoices,
} from "../src/providers.js";

describe("fiche Mistral", () => {
  const m = ONLINE_PROVIDERS.mistral;

  it("hôte UE imposé, en https, recommandé", () => {
    expect(m.baseUrl).toBe("https://api.eu.mistral.ai/v1");
    expect(new URL(m.baseUrl).host).toBe(m.host);
    expect(m.host).toBe("api.eu.mistral.ai");
    expect(m.euBaseUrl).toBeNull();
    expect(m.recommended).toBe(true);
    expect(m.displayName).toBe("Mistral AI");
  });

  it("étiquette « UE/AELE » seulement avec une source officielle datée", () => {
    expect(m.location).not.toBeNull();
    expect(m.location?.label).toBe("UE/AELE");
    expect(m.location?.source).toMatch(/^https:\/\/help\.mistral\.ai\//);
    expect(m.location?.readAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(locationLabelOf("mistral")).toBe("UE/AELE");
  });

  it("politique de confidentialité sourcée et datée ; conservation déclarée (30 jours, sauf option sans conservation)", () => {
    expect(m.privacy.source).toMatch(/^https:\/\/help\.mistral\.ai\//);
    expect(m.privacy.readAt).toBe("2026-11-25");
    expect(m.privacy.retention).toMatch(/^Selon ses conditions, 30 jours glissants .* sauf option « Zero Data Retention » \(offre payante\)\.$/);
    expect(m.privacy.unknown).toEqual([]);
    expect(m.privacy.training).toMatch(/gratuite/);
  });

  it("lien « Créer une clé » et lien des réglages de confidentialité", () => {
    expect(m.createKey.url).toBe("https://console.mistral.ai/api-keys");
    expect(m.privacySettingsUrl).toBe("https://admin.mistral.ai/");
  });

  it("cases d'accord : « J'ai compris » + offre payante sans entraînement", () => {
    expect(m.requiredAcks).toEqual(["understood", "mistral_paid_no_training"]);
    expect(missingAcks("mistral", ["understood"])).toEqual(["mistral_paid_no_training"]);
    expect(missingAcks("mistral", ["understood", "mistral_paid_no_training"])).toEqual([]);
  });

  it("aucun routage OpenRouter envoyé à Mistral : en-têtes seuls", () => {
    expect(onlineProviderPolicy("mistral")).toEqual({ headers: {} });
  });

  it("l'hôte Mistral est reconnu, une variante non UE ne l'est pas", () => {
    expect(onlineProviderForBaseUrl("https://api.eu.mistral.ai/v1")).toBe("mistral");
    expect(onlineProviderForBaseUrl("https://api.mistral.ai/v1")).toBe("unverified");
  });
});

describe("ordre d'affichage T1", () => {
  it("local, puis les fournisseurs UE, OpenRouter, et OpenAI en dernier", () => {
    expect(PROVIDER_CHOICE_ORDER).toEqual(["local", "mistral", "scaleway", "ovhcloud", "infomaniak", "openrouter", "openai"]);
  });

  it("OpenAI après les fournisseurs UE et OpenRouter, sans « Recommandé », avec la mention « traitement en Europe non garanti »", () => {
    const order = [...PROVIDER_CHOICE_ORDER];
    for (const before of ["mistral", "scaleway", "ovhcloud", "infomaniak", "openrouter"]) {
      expect(order.indexOf("openai")).toBeGreaterThan(order.indexOf(before));
    }
    expect(ONLINE_PROVIDERS.openai.recommended).toBe(false);
    expect(ONLINE_PROVIDERS.openai.location).toBeNull();
    expect(ONLINE_PROVIDERS.openai.regionNotice).toBe("Traitement en Europe non garanti");
    for (const eu of ["mistral", "scaleway", "ovhcloud"] as const) expect(ONLINE_PROVIDERS[eu].regionNotice).toBeNull();
  });

  it("providerChoices ne rend que les fiches branchées, dans l'ordre", () => {
    const ids: string[] = providerChoices().map((c) => c.id);
    expect(ids).toEqual(["local", "mistral", "scaleway", "ovhcloud", "infomaniak", "openrouter", "openai"]);
    for (const absent of ["anthropic", "gemini", "other"]) expect(ids).not.toContain(absent);
    for (const id of ids.slice(1)) expect(Object.keys(ONLINE_PROVIDERS)).toContain(id);
  });
});

// Moteur 2, lot 1 — fournisseurs compatibles OpenAI (Scaleway, OVHcloud, OpenAI) : une fiche par fournisseur, toutes
// construites par le même constructeur ; identifiants et cases d'accord à source unique ; modèles vocaux écartés.
import { describe, expect, it, vi } from "vitest";
import {
  CREATE_KEY_HOSTS,
  isAllowedCreateKeyUrl,
  isOnlineProviderId,
  isPlausibleProviderKey,
  listProviderModels,
  missingAcks,
  ONLINE_PROVIDER_IDS,
  ONLINE_PROVIDERS,
  onlineProviderForBaseUrl,
  onlineProviderPolicy,
  PROVIDER_ACK_IDS,
  providerKeyProblem,
  providerSheet,
  staticModelsFor,
  testProviderKey,
} from "../src/index.js";

const COMPAT = [
  ["scaleway", "Scaleway", "https://api.scaleway.ai/v1", "api.scaleway.ai"],
  ["ovhcloud", "OVHcloud", "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1", "oai.endpoints.kepler.ai.cloud.ovh.net"],
  ["openai", "OpenAI", "https://api.openai.com/v1", "api.openai.com"],
] as const;

const KEY = "compat-FAKEKEY-0123456789-wxyz";

describe("source unique des identifiants", () => {
  it("ONLINE_PROVIDER_IDS liste toutes les fiches, et seulement elles", () => {
    expect([...ONLINE_PROVIDER_IDS].sort()).toEqual(Object.keys(ONLINE_PROVIDERS).sort());
    expect([...ONLINE_PROVIDER_IDS].sort()).toEqual(["infomaniak", "mistral", "openai", "openrouter", "ovhcloud", "scaleway"]);
    for (const id of ONLINE_PROVIDER_IDS) expect(isOnlineProviderId(id)).toBe(true);
  });

  it("PROVIDER_ACK_IDS couvre toutes les cases exigées par les fiches", () => {
    expect([...PROVIDER_ACK_IDS].sort()).toEqual(["mistral_paid_no_training", "openrouter_zdr_only", "understood"]);
    for (const sheet of Object.values(ONLINE_PROVIDERS)) for (const a of sheet.requiredAcks) expect(PROVIDER_ACK_IDS).toContain(a);
  });
});

describe.each(COMPAT)("fiche %s", (id, displayName, baseUrl, host) => {
  it("hôte imposé, sans point d'accès UE ni politique propre", () => {
    const s = providerSheet(id);
    expect(s).toMatchObject({ id, displayName, baseUrl, host, euBaseUrl: null, keyTestPath: "/models", policy: { headers: {} } });
    expect(new URL(s.baseUrl).host).toBe(s.host);
    expect(onlineProviderPolicy(id)).toEqual({ headers: {} });
  });

  it("seule la case « J'ai compris » est exigée", () => {
    expect(providerSheet(id).requiredAcks).toEqual(["understood"]);
    expect(missingAcks(id, [])).toEqual(["understood"]);
    expect(missingAcks(id, ["understood"])).toEqual([]);
  });

  it("source officielle et date de lecture", () => {
    const s = providerSheet(id);
    expect(s.source).toMatch(/^https:\/\//);
    expect(s.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(s.privacy.source).toMatch(/^https:\/\//);
    if (s.location) expect(s.location.source).toMatch(/^https:\/\//);
    expect(s.createKey.url ?? s.createKey.path).toBeTruthy();
  });

  it("onlineProviderForBaseUrl reconnaît son hôte", () => {
    expect(onlineProviderForBaseUrl(baseUrl)).toBe(id);
    expect(onlineProviderForBaseUrl(`${baseUrl}/`)).toBe(id);
    expect(onlineProviderForBaseUrl(baseUrl.replace("https:", "http:"))).toBe("unverified");
  });

  it("table de modèles vide, liste lue chez le fournisseur", () => {
    expect(staticModelsFor(id)).toMatchObject({ providerId: id, models: [], defaultModelId: null });
  });

  it("« Tester la clé » appelle /models sur l'hôte de la fiche, sans redirection", async () => {
    const fetch = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(new Response("{}", { status: 200 })));
    const r = await testProviderKey({ providerId: id, apiKey: KEY, fetch });
    expect(r.outcome).toBe("ok");
    expect(fetch.mock.calls[0]![0]).toBe(`${baseUrl}/models`);
    expect(fetch.mock.calls[0]![1]?.redirect).toBe("error");
  });
});

describe("fiches compatibles OpenAI : même constructeur", () => {
  it("mêmes champs génériques pour les trois", () => {
    const shapes = COMPAT.map(([id]) => {
      const s = providerSheet(id);
      return { euBaseUrl: s.euBaseUrl, keyTestPath: s.keyTestPath, policy: s.policy, requiredAcks: s.requiredAcks };
    });
    expect(new Set(shapes.map((x) => JSON.stringify(x))).size).toBe(1);
  });

  it("aucune étiquette de lieu pour OpenAI (traitement en Europe non garanti)", () => {
    expect(providerSheet("openai").location).toBeNull();
  });
});

// Clés factices au format de chaque fournisseur (aucune vraie clé).
const FAKE_KEYS = {
  mistral: "FAKEmistral0123456789abcdefABCDEF",
  openrouter: "sk-or-v1-0000000000000000000000000000000000000000000000000000000000000000",
  scaleway: "00000000-1111-2222-3333-444444444444",
  // Jeton long à points (forme JWT) : format non documenté par OVHcloud, on ne doit pas le refuser.
  ovhcloud: `eyJhbGciOiJFZERTQSIsImtpZCI6IkZBS0UifQ.eyJmYWtlIjp0cnVlLCJwYWQiOiIke${"A".repeat(400)}fQ.${"B".repeat(86)}`,
  openai: "sk-proj-FAKEFAKEFAKEFAKE0000000000000000abcd",
} as const;

describe("isPlausibleProviderKey : une règle par fournisseur (source unique)", () => {
  it.each(Object.entries(FAKE_KEYS))("%s : clé factice au bon format acceptée", (id, key) => {
    expect(isPlausibleProviderKey(id as keyof typeof FAKE_KEYS, key)).toBe(true);
    expect(providerKeyProblem(id as keyof typeof FAKE_KEYS, key)).toBeNull();
  });

  it("Scaleway : clé secrète = UUID (8-4-4-4-12 hexadécimaux) ; une chaîne de 20 caractères d'une autre forme est refusée", () => {
    const refus = "Une clé Scaleway est un identifiant de la forme 8-4-4-4-12 (chiffres et lettres a à f).";
    for (const key of ["pas-une-cle-scaleway", "a".repeat(20), "0a9e5c1b7d3f4e629b18c4a7f0e2d351", "0a9e5c1b-7d3f-4e62-9b18-c4a7f0e2d35", "0a9e5c1b-7d3f-4e62-9b18-c4a7f0e2d35g"]) {
      expect(isPlausibleProviderKey("scaleway", key), key).toBe(false);
      expect(providerKeyProblem("scaleway", key)).toBe(refus);
    }
    expect(providerKeyProblem("scaleway", FAKE_KEYS.scaleway)).toBeNull();
    expect(isPlausibleProviderKey("scaleway", "0A9E5C1B-7D3F-4E62-9B18-C4A7F0E2D351")).toBe(true);
  });

  it("OpenRouter : préfixe sk-or- exigé", () => {
    expect(isPlausibleProviderKey("openrouter", FAKE_KEYS.openai)).toBe(false);
    expect(providerKeyProblem("openrouter", FAKE_KEYS.scaleway)).toBe("Une clé OpenRouter commence par « sk-or- ».");
  });

  it("OpenAI : préfixe sk- exigé", () => {
    expect(isPlausibleProviderKey("openai", FAKE_KEYS.scaleway)).toBe(false);
    expect(providerKeyProblem("openai", FAKE_KEYS.mistral)).toBe("Une clé OpenAI commence par « sk- ».");
  });

  it("OVHcloud : jeton long jusqu'à 4096 caractères, points autorisés, message propre au-delà", () => {
    expect(FAKE_KEYS.ovhcloud.length).toBeGreaterThan(200);
    expect(isPlausibleProviderKey("ovhcloud", "a".repeat(4096))).toBe(true);
    expect(isPlausibleProviderKey("ovhcloud", "a".repeat(4097))).toBe(false);
    expect(providerKeyProblem("ovhcloud", "a".repeat(4097))).toBe("Une clé OVHcloud compte de 20 à 4096 caractères.");
  });

  it("autres fournisseurs : 20 à 200 caractères, pas d'espace ni de caractère hors liste", () => {
    for (const id of ["mistral", "scaleway", "openai", "openrouter"] as const) {
      expect(isPlausibleProviderKey(id, FAKE_KEYS[id].slice(0, 19))).toBe(false);
      expect(isPlausibleProviderKey(id, `${FAKE_KEYS[id]}${"a".repeat(200)}`)).toBe(false);
      expect(isPlausibleProviderKey(id, `${FAKE_KEYS[id]} espace`)).toBe(false);
    }
    expect(isPlausibleProviderKey("ovhcloud", `${FAKE_KEYS.ovhcloud} espace`)).toBe(false);
    expect(providerKeyProblem("scaleway", "court")).toBe("Une clé Scaleway compte de 20 à 200 caractères.");
    expect(providerKeyProblem("mistral", `${FAKE_KEYS.mistral} x`)).toBe(
      "La clé Mistral AI contient un caractère non permis (espace ou signe hors lettres, chiffres, « . », « _ », « - »).",
    );
  });

  it("le message ne recopie jamais la clé", () => {
    for (const [id, key] of Object.entries(FAKE_KEYS)) {
      const msg = providerKeyProblem(id as keyof typeof FAKE_KEYS, `${key} !`);
      expect(msg).not.toBeNull();
      expect(msg).not.toContain(key.slice(0, 12));
    }
  });
});

describe("lien « Créer une clé » : https, hôte d'une liste fixe, jamais null", () => {
  it.each(ONLINE_PROVIDER_IDS)("%s", (id) => {
    const url = providerSheet(id).createKey.url;
    expect(typeof url).toBe("string");
    expect(new URL(url).protocol).toBe("https:");
    expect(CREATE_KEY_HOSTS).toContain(new URL(url).host);
    expect(isAllowedCreateKeyUrl(url)).toBe(true);
  });

  it("liens retenus (doc officielle la plus précise)", () => {
    expect(Object.fromEntries(ONLINE_PROVIDER_IDS.map((id) => [id, providerSheet(id).createKey.url]))).toEqual({
      mistral: "https://console.mistral.ai/api-keys",
      openrouter: "https://openrouter.ai/keys",
      scaleway: "https://www.scaleway.com/en/docs/iam/how-to/create-api-keys/",
      ovhcloud: "https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-getting-started",
      infomaniak: "https://manager.infomaniak.com/",
      openai: "https://platform.openai.com/api-keys",
    });
  });

  it("refuse http, hôte hors liste, identifiants, port", () => {
    for (const bad of [
      "http://platform.openai.com/api-keys",
      "https://evil.test/keys",
      "https://platform.openai.com.evil.test/",
      "https://user@platform.openai.com/api-keys",
      "https://platform.openai.com:8443/api-keys",
      "javascript:alert(1)",
      "pas une url",
    ]) {
      expect(isAllowedCreateKeyUrl(bad)).toBe(false);
    }
  });
});

describe("conservation des données : aucune phrase sans source officielle datée", () => {
  it.each(ONLINE_PROVIDER_IDS)("%s : conservation connue ⇒ source https et date ; inconnue ⇒ dite inconnue", (id) => {
    const p = providerSheet(id).privacy;
    expect(p.source).toMatch(/^https:\/\//);
    expect(p.readAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    if (p.retention === null) expect(p.unknown).toContain("retention");
    else expect(p.unknown).not.toContain("retention");
  });

  it("OVHcloud et Scaleway : conservation tirée de leur page officielle", () => {
    expect(providerSheet("ovhcloud").privacy).toMatchObject({
      source: "https://www.ovhcloud.com/en/public-cloud/ai-endpoints/",
      readAt: "2026-11-25",
    });
    expect(providerSheet("ovhcloud").privacy.retention).toMatch(/facturation/);
    expect(providerSheet("scaleway").privacy).toMatchObject({
      source: "https://www.scaleway.com/en/docs/generative-apis/reference-content/data-privacy/",
      readAt: "2026-11-25",
    });
    expect(providerSheet("scaleway").privacy.retention).toBe(
      "Selon ses conditions, aucune conservation par défaut. Après une erreur HTTP 500, une requête peut être gardée jusqu'à deux semaines ; en cas d'activité malveillante, son contenu peut être stocké temporairement.",
    );
  });
});

describe("liste des modèles : modèles vocaux écartés", () => {
  it.each(COMPAT)("%s : whisper, tts, speech, audio, solaria, nvr-tts écartés", async (id) => {
    const chat = id === "openai" ? "gpt-4.1" : "llama-3.3-70b-instruct";
    const data = [
      { id: chat },
      { id: "whisper-large-v3" },
      { id: "nvr-tts-fr-fr" },
      { id: "solaria-1" },
      { id: "gpt-4o-mini-tts" },
      { id: "speech-to-text-v2" },
      { id: "gpt-4o-audio-preview" },
      { id: "TTS-1" },
    ];
    const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ data }), { status: 200 })));
    const r = await listProviderModels({ providerId: id, apiKey: KEY, fetch });
    expect(r).toEqual({ ok: true, models: [{ id: chat, contextTokens: null }] });
  });
});

describe("liste des modèles OpenAI : seuls les modèles de conversation", () => {
  it("écarte transcription, temps réel, images, vidéo, anciens modèles de complétion, embeddings, modération, voix", async () => {
    const data = [
      "gpt-4.1",
      "gpt-4o-mini",
      "o4-mini",
      "gpt-4o-transcribe",
      "gpt-4o-realtime-preview",
      "dall-e-3",
      "gpt-image-1",
      "sora-2",
      "babbage-002",
      "davinci-002",
      "text-embedding-3-small",
      "omni-moderation-latest",
      "tts-1",
      "whisper-1",
      "gpt-3.5-turbo-instruct",
      "codex-mini-latest",
    ].map((id) => ({ id }));
    const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ data }), { status: 200 })));
    const r = await listProviderModels({ providerId: "openai", apiKey: KEY, fetch });
    expect(r.ok && r.models.map((m) => m.id)).toEqual(["gpt-4.1", "gpt-4o-mini", "o4-mini"]);
  });

  it("le filtre OpenAI ne touche pas les autres fournisseurs", async () => {
    const data = [{ id: "llama-3.3-70b-instruct" }, { id: "mistral-small-3.2-24b-instruct-2506" }];
    const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ data }), { status: 200 })));
    const r = await listProviderModels({ providerId: "scaleway", apiKey: KEY, fetch });
    expect(r.ok && r.models.length).toBe(2);
  });
});

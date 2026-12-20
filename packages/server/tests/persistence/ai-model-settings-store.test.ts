import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deriveKey, generateSalt } from "@praxia/storage";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { SCHEMA_VERSION } from "../../src/persistence/schema.js";
import {
  AiModelSettingsStore,
  ONLINE_CONSENT_VERSION,
  hasCurrentConsent,
} from "../../src/persistence/ai-model-settings-store.js";
import { resolveChatBackend } from "../../src/llm/chat-backend.js";

const FAKE_KEY = "sk-or-v1-FAKEFAKEFAKEFAKE0000abcd";

function freshDb() {
  const key = deriveKey("k", generateSalt());
  const path = join(mkdtempSync(join(tmpdir(), "praxia-aimodel-")), "praxia.db");
  return { db: openPraxiaDb({ path, key }), path, key };
}

describe("AiModelSettingsStore", () => {
  it("renvoie null quand aucun réglage n'est enregistré (repli env possible)", () => {
    const store = new AiModelSettingsStore(freshDb().db);
    expect(store.get({ cabinet_id: "cab-x" })).toBeNull();
  });

  it("enregistre le mode local par défaut avec le modèle par défaut", () => {
    const store = new AiModelSettingsStore(freshDb().db);
    const s = store.set({ cabinet_id: "cab-1", mode: "local" });
    expect(s.mode).toBe("local");
    expect(s.provider).toBe("openrouter");
    expect(s.modelId).toBe("qwen/qwen4-35b-a3b");
    expect(s.apiKey).toBeNull();
    expect(s.consentAt).toBeNull();
  });

  it("modèle déjà enregistré (ancien défaut Qwen3.8 27B) : gardé, jamais remplacé par le nouveau défaut", () => {
    const store = new AiModelSettingsStore(freshDb().db);
    store.set({ cabinet_id: "cab-1", mode: "local", modelId: "qwen/qwen3.8-27b" });
    const s = store.set({ cabinet_id: "cab-1", mode: "online", apiKey: FAKE_KEY, consentAt: "2026-11-14T10:00:00.000Z" });
    expect(s.modelId).toBe("qwen/qwen3.8-27b");
  });

  it("contexte : Auto (null) par défaut, choix explicite conservé au changement de modèle, null = retour en Auto", () => {
    const { db, path, key } = freshDb();
    const store = new AiModelSettingsStore(db);
    expect(store.set({ cabinet_id: "cab-1", mode: "local" }).contextLimit).toBeNull();
    store.set({ cabinet_id: "cab-1", mode: "local", contextLimit: 32_768 });
    expect(store.set({ cabinet_id: "cab-1", mode: "local", modelId: "qwen/qwen3.8-27b" }).contextLimit).toBe(32_768);
    expect(store.set({ cabinet_id: "cab-1", mode: "local", contextLimit: null }).contextLimit).toBeNull();
    // Installation antérieure : la colonne est ajoutée à l'ouverture, le réglage passe en Auto.
    db.exec("ALTER TABLE ai_model_settings DROP COLUMN context_limit");
    db.close();
    const reopened = new AiModelSettingsStore(openPraxiaDb({ path, key }));
    expect(reopened.get({ cabinet_id: "cab-1" })).toMatchObject({ contextLimit: null });
  });

  it("installation antérieure : l'ancien défaut Qwen3.8 hérité passe une fois à Qwen4 ; choisi ensuite, il reste", () => {
    const { db, path, key } = freshDb();
    new AiModelSettingsStore(db).set({ cabinet_id: "cab-1", mode: "local", modelId: "qwen/qwen3.8-27b" });
    db.exec("ALTER TABLE ai_model_settings DROP COLUMN context_limit");
    db.close();
    const upgraded = openPraxiaDb({ path, key });
    const store = new AiModelSettingsStore(upgraded);
    expect(store.get({ cabinet_id: "cab-1" })?.modelId).toBe("qwen/qwen4-35b-a3b");
    store.set({ cabinet_id: "cab-1", mode: "local", modelId: "qwen/qwen3.8-27b" });
    upgraded.close();
    expect(new AiModelSettingsStore(openPraxiaDb({ path, key })).get({ cabinet_id: "cab-1" })?.modelId).toBe("qwen/qwen3.8-27b");
  });

  it("installation antérieure : un autre modèle, forcément choisi, reste", () => {
    const { db, path, key } = freshDb();
    new AiModelSettingsStore(db).set({ cabinet_id: "cab-1", mode: "local", modelId: "qwen/qwen3.6-35b-a3b" });
    db.exec("ALTER TABLE ai_model_settings DROP COLUMN context_limit");
    db.close();
    expect(new AiModelSettingsStore(openPraxiaDb({ path, key })).get({ cabinet_id: "cab-1" })?.modelId).toBe("qwen/qwen3.6-35b-a3b");
  });

  it("refuse le passage en ligne sans clé ou sans consentement", () => {
    const store = new AiModelSettingsStore(freshDb().db);
    expect(() => store.set({ cabinet_id: "cab-1", mode: "online", consentAt: "2026-11-14T10:00:00.000Z" })).toThrow();
    expect(() => store.set({ cabinet_id: "cab-1", mode: "online", apiKey: FAKE_KEY })).toThrow();
    expect(store.get({ cabinet_id: "cab-1" })).toBeNull();
  });

  it("passe en ligne avec clé + consentement et relit la clé côté serveur", () => {
    const store = new AiModelSettingsStore(freshDb().db);
    store.set({ cabinet_id: "cab-1", mode: "online", apiKey: FAKE_KEY, consentAt: "2026-11-14T10:00:00.000Z" });
    const s = store.get({ cabinet_id: "cab-1" });
    expect(s?.mode).toBe("online");
    expect(s?.apiKey).toBe(FAKE_KEY);
    expect(s?.consentAt).toBe("2026-11-14T10:00:00.000Z");
  });

  it("clé : undefined la conserve, null l'efface, string la remplace", () => {
    const store = new AiModelSettingsStore(freshDb().db);
    store.set({ cabinet_id: "cab-1", mode: "local", apiKey: FAKE_KEY });
    store.set({ cabinet_id: "cab-1", mode: "local", modelId: "qwen/qwen3.8-flash" });
    expect(store.get({ cabinet_id: "cab-1" })?.apiKey).toBe(FAKE_KEY);
    expect(store.get({ cabinet_id: "cab-1" })?.modelId).toBe("qwen/qwen3.8-flash");
    store.set({ cabinet_id: "cab-1", mode: "local", apiKey: "sk-or-v1-OTHERFAKE00001234" });
    expect(store.get({ cabinet_id: "cab-1" })?.apiKey).toBe("sk-or-v1-OTHERFAKE00001234");
    store.set({ cabinet_id: "cab-1", mode: "local", apiKey: null });
    expect(store.get({ cabinet_id: "cab-1" })?.apiKey).toBeNull();
  });

  it("I-1 : le consentement est enregistré avec la version courante du texte (2)", () => {
    const store = new AiModelSettingsStore(freshDb().db);
    expect(ONLINE_CONSENT_VERSION).toBe(2);
    store.set({ cabinet_id: "cab-1", mode: "online", apiKey: FAKE_KEY, consentAt: "2026-11-14T10:00:00.000Z" });
    const s = store.get({ cabinet_id: "cab-1" });
    expect(s?.consentVersion).toBe(2);
    expect(s && hasCurrentConsent(s)).toBe(true);
    store.set({ cabinet_id: "cab-1", mode: "local", consentAt: null });
    expect(store.get({ cabinet_id: "cab-1" })?.consentVersion).toBeNull();
  });

  it("I-1 : un consentement sans version (texte antérieur) vaut non-consentement partout", () => {
    const { db } = freshDb();
    const store = new AiModelSettingsStore(db);
    store.set({ cabinet_id: "cab-1", mode: "online", apiKey: FAKE_KEY, consentAt: "2026-11-14T10:00:00.000Z" });
    store.setProvider({ cabinet_id: "cab-1", providerId: "openrouter", acks: ["understood", "openrouter_zdr_only"] });
    for (const version of [null, 1]) {
      db.prepare("UPDATE ai_model_settings SET consent_version = ? WHERE cabinet_id = 'cab-1'").run(version);
      const s = store.get({ cabinet_id: "cab-1" })!;
      expect(hasCurrentConsent(s)).toBe(false);
      expect(resolveChatBackend({ cabinet_id: "cab-1", env: {}, store }).kind).toBe("local");
      expect(() => store.set({ cabinet_id: "cab-1", mode: "online" })).toThrow();
    }
    // Un nouvel accord rétablit le mode en ligne avec la version courante.
    store.set({ cabinet_id: "cab-1", mode: "online", consentAt: "2026-11-15T10:00:00.000Z" });
    expect(store.get({ cabinet_id: "cab-1" })?.consentVersion).toBe(ONLINE_CONSENT_VERSION);
    expect(resolveChatBackend({ cabinet_id: "cab-1", env: {}, store }).kind).toBe("online");
  });

  it("v29 : ajoute consent_version à une base v28 sans perdre le réglage (idempotent)", () => {
    const { db, path, key } = freshDb();
    const store = new AiModelSettingsStore(db);
    store.set({ cabinet_id: "cab-1", mode: "online", apiKey: FAKE_KEY, consentAt: "2026-11-14T10:00:00.000Z" });
    db.exec("ALTER TABLE ai_model_settings DROP COLUMN consent_version");
    db.pragma("user_version = 28");
    db.close();
    const db2 = openPraxiaDb({ path, key });
    const cols = (db2.pragma("table_info(ai_model_settings)") as Array<{ name: string }>).map((c) => c.name);
    expect(cols).toContain("consent_version");
    expect(db2.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    const s = new AiModelSettingsStore(db2).get({ cabinet_id: "cab-1" });
    expect(s).toMatchObject({ apiKey: FAKE_KEY, consentAt: "2026-11-14T10:00:00.000Z", consentVersion: null });
    db2.close();
    openPraxiaDb({ path, key }).close();
  });

  it("migration de la clé historique : ne perd jamais une clé quand la ligne openrouter existe déjà", () => {
    const { db, path, key } = freshDb();
    const store = new AiModelSettingsStore(db);
    store.set({ cabinet_id: "cab-1", mode: "local" });
    store.setProvider({ cabinet_id: "cab-1", providerId: "openrouter", apiKey: "sk-or-v1-ANCIENNEANCIENNE0000aaaa" }); // gitleaks:allow
    // Ancienne version de l'app (retour arrière) : la clé ressaisie vit dans la colonne historique.
    db.prepare("UPDATE ai_model_settings SET api_key_blob = ? WHERE cabinet_id = 'cab-1'").run(FAKE_KEY);
    db.close();
    const db2 = openPraxiaDb({ path, key });
    const s = new AiModelSettingsStore(db2).getProvider({ cabinet_id: "cab-1", providerId: "openrouter" });
    expect(s?.apiKey).toBe(FAKE_KEY);
    const legacy = db2.prepare("SELECT api_key_blob FROM ai_model_settings WHERE cabinet_id = 'cab-1'").get() as { api_key_blob: string | null };
    expect(legacy.api_key_blob).toBeNull();
    db2.close();
  });

  it("modèle personnalisé : la marque unverified est relue après réouverture, et absente des modèles lus", () => {
    const { db, path, key } = freshDb();
    new AiModelSettingsStore(db).setProvider({
      cabinet_id: "cab-1",
      providerId: "scaleway",
      verifiedModels: [{ id: "lu-chez-le-fournisseur", contextTokens: 8192 }, { id: "vendor/perso", contextTokens: null, unverified: true }],
    });
    db.close();
    const reopened = new AiModelSettingsStore(openPraxiaDb({ path, key }));
    expect(reopened.getProvider({ cabinet_id: "cab-1", providerId: "scaleway" })?.verifiedModels).toEqual([
      { id: "lu-chez-le-fournisseur", contextTokens: 8192 },
      { id: "vendor/perso", contextTokens: null, unverified: true },
    ]);
  });

  it("ne mélange pas les réglages entre cabinets", () => {
    const store = new AiModelSettingsStore(freshDb().db);
    store.set({ cabinet_id: "cab-a", mode: "online", apiKey: FAKE_KEY, consentAt: "2026-11-14T10:00:00.000Z" });
    expect(store.get({ cabinet_id: "cab-b" })).toBeNull();
  });

  it("schéma v22 : la table existe sur une base neuve", () => {
    const { db } = freshDb();
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(22);
    const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ai_model_settings'").get();
    expect(row).toBeTruthy();
  });

  it("rattrape une base déjà à jour (user_version) sans la table", () => {
    const { db, path, key } = freshDb();
    db.exec("DROP TABLE ai_model_settings");
    db.close();
    const reopened = openPraxiaDb({ path, key });
    const row = reopened
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ai_model_settings'")
      .get();
    expect(row).toBeTruthy();
  });

  // Infomaniak : identifiant de produit rangé dans `options_json` (base chiffrée), à côté de `euEndpoint`, pas avec la clé.
  it("identifiant de produit Infomaniak : rangé dans options_json, relu après réouverture, conservé si absent", () => {
    const { db, path, key } = freshDb();
    const store = new AiModelSettingsStore(db);
    store.setProvider({ cabinet_id: "cab-1", providerId: "infomaniak", apiKey: "infomaniak-FAKE-TOKEN-0123456789", productId: "66437" });
    store.setProvider({ cabinet_id: "cab-1", providerId: "infomaniak", acks: ["understood"] });
    const row = db
      .prepare("SELECT options_json, api_key_blob FROM online_provider_settings WHERE cabinet_id = ? AND provider_id = ?")
      .get("cab-1", "infomaniak") as { options_json: string; api_key_blob: string };
    expect(JSON.parse(row.options_json)).toEqual({ euEndpoint: false, productId: "66437" });
    expect(row.options_json).not.toContain("FAKE-TOKEN");
    db.close();
    const reopened = new AiModelSettingsStore(openPraxiaDb({ path, key }));
    expect(reopened.getProvider({ cabinet_id: "cab-1", providerId: "infomaniak" })).toMatchObject({ productId: "66437", acks: ["understood"] });
  });

  it("identifiant de produit : null l'efface ; un identifiant qui change vide les modèles vérifiés (autre produit)", () => {
    const { db } = freshDb();
    const store = new AiModelSettingsStore(db);
    const m = [{ id: "modele-a", contextTokens: null }];
    store.setProvider({ cabinet_id: "cab-1", providerId: "infomaniak", productId: "66437", verifiedModels: m });
    // Même identifiant renvoyé : modèles gardés.
    store.setProvider({ cabinet_id: "cab-1", providerId: "infomaniak", productId: "66437" });
    expect(store.getProvider({ cabinet_id: "cab-1", providerId: "infomaniak" })?.verifiedModels).toEqual(m);
    store.setProvider({ cabinet_id: "cab-1", providerId: "infomaniak", productId: "88353" });
    expect(store.getProvider({ cabinet_id: "cab-1", providerId: "infomaniak" })).toMatchObject({ productId: "88353", verifiedModels: [] });
    store.setProvider({ cabinet_id: "cab-1", providerId: "infomaniak", verifiedModels: m });
    store.setProvider({ cabinet_id: "cab-1", providerId: "infomaniak", productId: null });
    expect(store.getProvider({ cabinet_id: "cab-1", providerId: "infomaniak" })).toMatchObject({ productId: null, verifiedModels: [] });
  });

  it("identifiant de produit : refusé à l'écriture s'il est invalide ou pour un autre fournisseur ; valeur corrompue relue comme absente", () => {
    const { db } = freshDb();
    const store = new AiModelSettingsStore(db);
    expect(() => store.setProvider({ cabinet_id: "cab-1", providerId: "infomaniak", productId: "1/../x" })).toThrow();
    expect(() => store.setProvider({ cabinet_id: "cab-1", providerId: "scaleway", productId: "66437" })).toThrow();
    store.setProvider({ cabinet_id: "cab-1", providerId: "infomaniak", productId: "66437" });
    db.prepare("UPDATE online_provider_settings SET options_json = ? WHERE provider_id = ?").run(JSON.stringify({ productId: "1/../x" }), "infomaniak");
    expect(store.getProvider({ cabinet_id: "cab-1", providerId: "infomaniak" })?.productId).toBeNull();
    expect(store.getProvider({ cabinet_id: "cab-1", providerId: "scaleway" })?.productId ?? null).toBeNull();
  });
});

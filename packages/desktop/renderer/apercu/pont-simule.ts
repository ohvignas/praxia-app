// Faux pont `window.praxia` du mode aperçu : mêmes méthodes que le vrai preload, réponses fictives et cohérentes,
// état en mémoire du navigateur. Typé contre `PraxiaBridge` du PRELOAD (electron/preload.ts), en `Required<>` :
// une méthode ajoutée au preload casse la compilation (`pnpm typecheck`) tant qu'elle n'est pas simulée ici.
// Un appel à une méthode que le preload n'expose pas passe par le Proxy de `envelopperPont` : erreur lisible dans
// la console et promesse rejetée, jamais un blocage silencieux.
//
// AUCUN appel réseau, aucun secret, aucune donnée réelle : noms et chemins inventés.

import type { PraxiaBridge as PontPreload } from "../../electron/preload";
import type {
  CharterAcceptanceRecord,
  JurisdictionId,
  LegalApiHealthResult,
  LegalKnowledgeStatus,
  LegalPackInstallProgress,
  ModelInstallProgress,
  StorageChoiceRequest,
} from "../praxia-bridge.d";
import {
  acceptCustomModel,
  modelChoicesForTier,
  providerKeyProblem,
  resolveTierFromRamGb,
  type OnlineProviderId,
} from "@praxia/model-selector/public";
import { formatBytes } from "../../electron/format-units";
import type { Scenario } from "./scenarios";
import { CLES_REFUSEES } from "./cles-essai";

/** Adresse fictive du serveur local simulé : `.invalid` ne se résout jamais, et `fetch` l'intercepte. */
export const BASE_URL_APERCU = "http://serveur-local.apercu.invalid";

const GO = 1024 ** 3;

/** Relevé du 25/11/2026 : sources servies par le `/health` de production, chiffres et dates tels que servis. */
export const RELEVE_PRODUCTION_25_11_2026 = [
  { id: "bofip", lastUpdate: "2026-10-28", documents: 6_307, coveragePercent: null, served: true },
  { id: "constit", lastUpdate: "2026-11-24", documents: 7_423, coveragePercent: null, served: true },
  { id: "dila-cnil", lastUpdate: "2026-11-19", documents: 9_983, coveragePercent: null, served: true },
  { id: "dila-dole", lastUpdate: "2026-11-19", documents: 3_605, coveragePercent: null, served: true },
  { id: "dila-legifrance-open-data", lastUpdate: "2026-11-24", documents: 742_581, coveragePercent: null, served: true },
  { id: "jade", lastUpdate: null, documents: null, coveragePercent: null, served: true },
  { id: "judilibre", lastUpdate: "2026-11-20", documents: 173_348, coveragePercent: null, served: true },
  { id: "justice-admin-caa", lastUpdate: "2026-11-19", documents: 58_382, coveragePercent: null, served: true },
  { id: "justice-admin-ce", lastUpdate: "2026-11-19", documents: 17_126, coveragePercent: null, served: true },
  { id: "justice-admin-ta", lastUpdate: "2026-11-17", documents: 422_855, coveragePercent: null, served: true },
  { id: "kali", lastUpdate: "2026-11-24", documents: 190_197, coveragePercent: null, served: true },
  { id: "qe-an", lastUpdate: "2026-11-17", documents: 19_795, coveragePercent: null, served: true },
  { id: "qe-senat", lastUpdate: "2026-11-19", documents: 227_546, coveragePercent: null, served: true },
] as const;

/** Phrase de récupération FICTIVE (24 mots), propre au mode aperçu : elle ne protège aucun coffre. */
export const PHRASE_APERCU =
  "apercu fictif cahier lampe orange piano rivage sable tulipe vallon zephyr album " +
  "balcon cerise domino ecluse falaise girafe hamac igloo jardin kiwi lagune melodie";

// Chemins repris du harnais de captures de l'accueil (même faux poste « maitre-exemple »).
export const CHEMIN_DONNEES_APERCU = "/Users/maitre-exemple/Praxia";
export const CHEMIN_ICLOUD_APERCU = "/Users/maitre-exemple/Library/Mobile Documents/com~apple~CloudDocs/Praxia";
export const CHEMIN_ESSAI_APERCU = "/Users/maitre-exemple/Library/Application Support/Praxia-essai";

type Listener<T> = (payload: T) => void;

class Emetteur {
  private readonly ecoutes = new Map<string, Set<Listener<unknown>>>();
  on<T>(canal: string, cb: Listener<T>): () => void {
    const set = this.ecoutes.get(canal) ?? new Set();
    set.add(cb as Listener<unknown>);
    this.ecoutes.set(canal, set);
    return () => set.delete(cb as Listener<unknown>);
  }
  emettre<T>(canal: string, payload: T): void {
    for (const cb of this.ecoutes.get(canal) ?? []) {
      try {
        cb(payload);
      } catch (err) {
        console.error(`[aperçu] écouteur ${canal}`, err);
      }
    }
  }
}

export interface OptionsPont {
  /** Latence simulée de chaque appel (ms). 0 dans les tests. */
  latence?: number;
  /** Durée d'un téléchargement simulé (modèle, pack), en ms. */
  dureeTelechargement?: number;
}

/** État du faux poste, lisible par le panneau et les tests. */
export interface EtatPoste {
  stockageConfigure: boolean;
  dataRoot: string | null;
  licence: boolean;
  email: string | null;
  phrase: "absent" | "pending" | "confirmed";
  servicesDemarres: boolean;
  modeleActif: string;
  modelesInstalles: string[];
  pack: { version: string; installedAt: string } | null;
  juridiction: JurisdictionId | null;
  autoLock: boolean;
  idleLock: number;
  contextLength: number;
  premiumConsent: boolean;
  mcpActifs: string[];
  notifierBibliotheque: boolean;
}

export interface PontSimule {
  pont: Required<PontPreload>;
  etat: EtatPoste;
  emetteur: Emetteur;
  /** Simule le verrou d'inactivité (écran LockGate). */
  verrouiller(): void;
}

function attendre(ms: number): Promise<void> {
  return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
}

function modelesDuPalier(ramGo: number) {
  const choix = modelChoicesForTier(resolveTierFromRamGb(ramGo) ?? "standard");
  return { choix, recommande: choix[choix.recommended] };
}

function santeBibliotheque(s: Scenario): LegalApiHealthResult {
  const checkedAt = new Date().toISOString();
  switch (s.bibliotheque) {
    case "hors-ligne":
      return { kind: "offline", checkedAt };
    case "erreur":
      return { kind: "error", checkedAt, reason: "http" };
    case "desactivee":
      return { kind: "error", checkedAt, reason: "disabled" };
    case "demarrage":
      return {
        kind: "ok",
        checkedAt,
        latencyMs: 912,
        health: { ok: false, phase: "loading", baseVersion: null, builtAt: null, sourceKind: null, docCount: null, sources: null },
      };
    case "en-ligne":
      return {
        kind: "ok",
        checkedAt,
        latencyMs: 142,
        health: {
          ok: true,
          phase: "ready",
          baseVersion: "2026.11.20-apercu",
          builtAt: "2026-11-20T04:00:00.000Z",
          sourceKind: "praxia-legal-server-index",
          // Relevé du 25/11/2026 du `/health` de production (13 sources servies), figé : mêmes ids et chiffres.
          docCount: 1_879_148,
          sources: RELEVE_PRODUCTION_25_11_2026.map((s) => ({ ...s })),
        },
      };
  }
}

/** Crée le faux pont pour un scénario. Aucune donnée ne quitte la mémoire de la page. */
export function creerPontSimule(s: Scenario, options: OptionsPont = {}): PontSimule {
  const latence = options.latence ?? 180;
  const dureeTelechargement = options.dureeTelechargement ?? 6000;
  const lent = () => attendre(latence);
  const emetteur = new Emetteur();
  const { recommande } = modelesDuPalier(s.ramGo);
  let choixStockage = 0;

  const etat: EtatPoste = {
    stockageConfigure: s.baseInitialisee || s.modeEssai,
    dataRoot: s.modeEssai ? CHEMIN_ESSAI_APERCU : s.baseInitialisee ? CHEMIN_DONNEES_APERCU : null,
    licence: s.licenceValide,
    email: s.licenceValide ? "camille.exemple@cabinet-exemple.invalid" : null,
    phrase: s.baseInitialisee ? "confirmed" : "absent",
    servicesDemarres: s.baseInitialisee,
    modeleActif: recommande.ollamaPullId,
    modelesInstalles: s.baseInitialisee ? [recommande.ollamaPullId] : [],
    pack: null,
    juridiction: s.baseInitialisee ? "FR" : null,
    autoLock: true,
    idleLock: 15,
    contextLength: s.ramGo >= 32 ? 32768 : 16384,
    premiumConsent: false,
    mcpActifs: ["praxia-legal"],
    notifierBibliotheque: true,
  };

  const usage = () =>
    etat.stockageConfigure
      ? {
          totalBytes: 9.4 * GO,
          totalLabel: "9,4 Go",
          modelsBytes: 8.1 * GO,
          modelsLabel: "8,1 Go",
          dataBytes: 1.3 * GO,
          dataLabel: "1,3 Go",
        }
      : null;

  const licenceResultat = () => ({
    valid: etat.licence,
    status: etat.licence ? "active" : "missing",
    ...(etat.licence ? { seat: 1 } : {}),
    offlineGrace: false,
    updatesAllowed: etat.licence,
    tier: "standard" as const,
  });

  function telechargementSimule(canal: string, etapes: (pct: number) => unknown): Promise<void> {
    return new Promise((resolve) => {
      const pas = 20;
      let i = 0;
      const tick = () => {
        i += 1;
        emetteur.emettre(canal, etapes(Math.min(100, Math.round((i / pas) * 100))));
        if (i >= pas) resolve();
        else setTimeout(tick, dureeTelechargement / pas);
      };
      setTimeout(tick, 0);
    });
  }

  let echecsModeleRestants = s.echecModele ? 1 : 0;
  async function installerModele(modelId: string) {
    await lent();
    if (!etat.stockageConfigure) throw new Error("Aperçu : choisissez d'abord un emplacement de stockage.");
    if (echecsModeleRestants > 0) {
      echecsModeleRestants -= 1;
      // Même forme qu'un refus réel d'Ollama, enveloppé comme une erreur IPC (le wizard retire l'enveloppe).
      throw new Error("Error invoking remote method 'praxia:install-model': Error: Ollama pull failed with HTTP 500 (aperçu : échec simulé)");
    }
    const total = 8.1 * GO;
    await telechargementSimule("model-progress", (pct): ModelInstallProgress => ({
      model: modelId,
      status: pct >= 100 ? "success" : "pulling",
      percent: pct,
      completed: Math.round((total * pct) / 100),
      total,
    }));
    if (!etat.modelesInstalles.includes(modelId)) etat.modelesInstalles.push(modelId);
    etat.modeleActif = modelId;
    return { status: "installed" as const, model: modelId, displayName: modelId };
  }

  const statutBibliotheque = (): LegalKnowledgeStatus => ({
    selectedJurisdictionId: etat.juridiction,
    selectedAt: etat.juridiction ? "2026-11-25T09:00:00.000Z" : null,
    lastUpdateCheckAt: null,
    dismissedBannerVersion: null,
    notifyOnLibraryUpdate: etat.notifierBibliotheque,
    repositoryConfigured: true,
    storageConfigured: etat.stockageConfigure,
    pack: etat.pack
      ? {
          status: "installed",
          jurisdictionId: "FR",
          packId: "fr-apercu",
          version: etat.pack.version,
          installedAt: etat.pack.installedAt,
          activeDir: `${etat.dataRoot ?? CHEMIN_DONNEES_APERCU}/legal-packs/FR`,
          previousVersion: null,
          generatedAt: "2026-11-20T04:00:00.000Z",
          sourceStats: [
            { sourceId: "dila-legifrance-open-data", documents: 412_903, bytes: 2.1 * GO },
            { sourceId: "judilibre", documents: 512_330, bytes: 1.4 * GO },
          ],
        }
      : etat.juridiction
        ? { status: "not_installed", jurisdictionId: etat.juridiction }
        : null,
  });

  const infoLien = () => ({
    role: "standalone" as const,
    unlocked: false,
    connectionStatus: "standalone" as const,
    docsPath: "docs/ops/praxia-link-setup.md",
  });

  const refusNonSimule = (quoi: string) => Promise.reject(new Error(`Aperçu : ${quoi} n'est pas disponible dans le navigateur.`));

  // Fournisseurs en ligne simulés (aperçu seulement) : clés gardées en mémoire, jamais journalisées ni envoyées.
  // Toute clé au BON format du fournisseur est acceptée, sauf la clé « refusée » (CLES_REFUSEES), qui garde le cas
  // d'erreur. Modèles Mistral simulés, OpenRouter = liste figée.
  const clesSimulees = new Map<OnlineProviderId, string>();
  const MODELES_SIMULES: Record<Exclude<OnlineProviderId, "openrouter">, string[]> = {
    mistral: ["mistral-small-latest", "mistral-medium-latest"],
    scaleway: ["apercu-scaleway-small", "apercu-scaleway-large"],
    ovhcloud: ["apercu-ovhcloud-small", "apercu-ovhcloud-large"],
    openai: ["apercu-openai-mini", "apercu-openai-large"],
    infomaniak: ["apercu-infomaniak-small", "apercu-infomaniak-large"],
  };
  // Infomaniak : identifiant de produit FICTIF. Champ laissé vide : l'aperçu « lit » un seul produit sur le compte.
  const produitsSimules = new Map<OnlineProviderId, string>();
  const PRODUIT_APERCU = { productId: "88353", name: "LLM API (aperçu)", account: "Cabinet d'essai" };
  const etatCle = (providerId: OnlineProviderId) => {
    const k = clesSimulees.get(providerId);
    return {
      providerId,
      hasKey: k !== undefined,
      keyHint: k ? `…${k.slice(-4)}` : null,
      staged: true,
      ...(providerId === "infomaniak" ? { productId: produitsSimules.get(providerId) ?? null } : {}),
    };
  };
  // `&echec=cle-…` : un échec de clé Mistral simulé, levé au premier « Réessayer ».
  let echecsCle = s.echecCle ? [{ providerId: "mistral" as const, kind: s.echecCle, keyPresent: true }] : [];
  const onlineProviders: PontPreload["onlineProviders"] = {
    list: async () => ({ ready: false, settings: null, staged: [etatCle("mistral"), etatCle("openrouter")], failures: echecsCle }),
    retry: async () => {
      const flushed = echecsCle.map((f) => f.providerId);
      echecsCle = [];
      return { flushed, failed: [], errors: [] };
    },
    // Aperçu : rien ne s'ouvre (pas de navigateur du système) ; le principal vérifie l'hôte dans l'app.
    openCreateKey: async () => ({ opened: true as const }),
    setKey: async ({ providerId, apiKey, productId }) => {
      if (apiKey !== undefined) clesSimulees.set(providerId, apiKey);
      if (productId !== undefined) produitsSimules.set(providerId, productId);
      else if (providerId === "infomaniak" && apiKey !== undefined) {
        produitsSimules.set(providerId, PRODUIT_APERCU.productId);
        return { ...etatCle(providerId), products: [PRODUIT_APERCU] };
      }
      return etatCle(providerId);
    },
    clearKey: async ({ providerId }) => {
      clesSimulees.delete(providerId);
      return etatCle(providerId);
    },
    testKey: async ({ providerId }) => {
      const cle = clesSimulees.get(providerId);
      return cle !== undefined && providerKeyProblem(providerId, cle) === null && cle !== CLES_REFUSEES[providerId]
        ? { ok: true, outcome: "ok" as const, message: "Clé acceptée par le fournisseur (aperçu)." }
        : { ok: false, outcome: "key_refused" as const, message: "Clé refusée par le fournisseur (aperçu)." };
    },
    refreshModels: async ({ providerId }) =>
      providerId === "openrouter"
        ? {
            ok: true,
            models: [
              { id: "qwen/qwen4-35b-a3b", label: "Qwen4 35B A3B (recommandé)", contextTokens: 1_048_576, priceTier: null, origin: "table" },
              { id: "qwen/qwen3.8-27b", label: "Qwen3.8 27B", contextTokens: null, priceTier: null, origin: "table" },
              { id: "qwen/qwen3.6-35b-a3b", label: "Qwen3.6 35B A3B", contextTokens: null, priceTier: null, origin: "table" },
            ],
          }
        : {
            ok: true,
            // Identifiants FICTIFS de l'aperçu (aucun appel) : deux par fournisseur.
            models: MODELES_SIMULES[providerId].map((id) => ({ id, label: id, contextTokens: 131072, priceTier: null, origin: "verified" })),
          },
    // Même règle que le principal (acceptCustomModel) : retenu hors liste, marqué « unverified », aucun appel.
    verifyCustomModel: async ({ providerId, modelId }) => {
      const r = acceptCustomModel(providerId, modelId);
      return r.ok
        ? { ok: true, models: [{ id: r.model.id, label: r.model.id, contextTokens: null, priceTier: null, origin: "unverified" }] }
        : { ok: false, reason: r.reason, message: r.message };
    },
    setAcks: async ({ providerId, acks }) => ({ providerId, acks, staged: true }),
    select: async () => ({}),
  };

  let charteAcceptee: CharterAcceptanceRecord | null = null;
  const pont: Required<PontPreload> = {
    onlineProviders: onlineProviders!,
    getSystemInfo: async () => ({
      platform: "darwin",
      arch: "arm64",
      cpuModel: "Apple M3 (aperçu)",
      cpuCores: 8,
      totalMemGb: s.ramGo,
      osRelease: "25.0.0",
      hostname: "mac-apercu",
    }),
    notifyNative: async (payload) => {
      console.info("[aperçu] notification native simulée :", payload.title, "—", payload.body);
      return { ok: true };
    },
    getModelInfo: async () => ({
      id: etat.modeleActif,
      name: recommande.displayName,
      sizeLabel: formatBytes(recommande.sizeGb * 1024 ** 3),
      description: "Modèle fictif du mode aperçu.",
    }),
    getStorageInfo: async () => {
      await lent();
      return {
        configured: etat.stockageConfigure,
        dataRoot: etat.dataRoot,
        totalRamGb: s.ramGo,
        modelName: recommande.displayName,
        modelSize: formatBytes(recommande.sizeGb * 1024 ** 3),
        embeddingName: "bge-m3",
        embeddingSize: "1,2 Go",
        requiredSpace: "10 Go",
        contextLength: etat.contextLength,
        usage: usage(),
      };
    },
    getBridgeConfig: async () => ({ baseUrl: BASE_URL_APERCU, token: "jeton-fictif-apercu" }),
    getAccountIdentity: async () => (etat.licence ? { email: etat.email, seat: 1, status: "active" } : null),
    getSecurityState: async () => ({
      biometricAvailable: s.touchId !== "indisponible",
      autoLockEnabled: etat.autoLock,
      idleLockMinutes: etat.idleLock,
      defaultIdleLockMinutes: 15,
    }),
    setAutoLockEnabled: async (enabled) => {
      etat.autoLock = enabled;
      return { autoLockEnabled: enabled };
    },
    setIdleLock: async (minutes) => {
      etat.idleLock = minutes;
      return { idleLockMinutes: minutes };
    },
    getContextLengthState: async () => ({
      contextLength: etat.contextLength,
      recommended: s.ramGo >= 32 ? 32768 : 16384,
      maxSafe: s.ramGo >= 32 ? 65536 : 32768,
      floor: 8192,
      absoluteMax: 131072,
    }),
    setContextLength: async (value) => {
      etat.contextLength = value;
      return { contextLength: value, reverted: false };
    },
    getPremiumLlmState: async () => ({ consent: etat.premiumConsent, premium: false }),
    setPremiumLlmConsent: async (consent) => {
      etat.premiumConsent = consent;
      return { consent, premium: false };
    },
    mcp: {
      getSettings: async () => ({
        connectors: [
          { id: "praxia-legal", label: "Bibliothèque juridique", description: "Recherche dans les sources juridiques (aperçu)." },
          { id: "praxia-cabinet", label: "Affaires du cabinet", description: "Accès aux affaires (aperçu)." },
        ],
        enabled: [...etat.mcpActifs],
      }),
      setSettings: async ({ enabled }) => {
        etat.mcpActifs = [...enabled];
        return { connectors: [], enabled: [...enabled] };
      },
      getExternalAccess: async () => ({
        unlocked: false,
        cabinetServerAvailable: false,
        backendPort: 0,
        sseUrl: "",
        sseEnabled: false,
        hasToken: false,
        tokenFingerprint: null,
        tokenCreatedAt: null,
        dataDir: etat.dataRoot,
        stdioServerPath: null,
        internalConnectorEnabled: false,
        anonymizeEgress: true,
        docsPath: "docs/ops/mcp.md",
      }),
      setExternalSse: async () => ({ ok: false, reason: "Aperçu : accès externe non simulé." }),
      generateExternalToken: async () => ({ ok: false, reason: "Aperçu : aucun jeton n'est créé dans le navigateur." }),
      revokeExternalToken: async () => ({ ok: true }),
    },
    openPortal: async (path) => {
      console.info(`[aperçu] ouverture du portail simulée (aucune navigation) : ${path}`);
      return { opened: true };
    },
    startPremiumCheckout: async () => ({ ok: false, reason: "Aperçu : aucun paiement dans le navigateur." }),
    getLegalKnowledgeStatus: async () => {
      await lent();
      return statutBibliotheque();
    },
    setLegalJurisdiction: async (jurisdictionId) => {
      etat.juridiction = jurisdictionId;
      return statutBibliotheque();
    },
    installLegalKnowledge: async () => {
      await lent();
      if (s.bibliotheque !== "desactivee") return { status: "skipped", reason: "online_library" };
      if (!etat.licence) return { status: "skipped", reason: "updates_not_entitled" };
      if (!etat.stockageConfigure) return { status: "skipped", reason: "storage_not_configured" };
      const total = 3.6 * GO;
      await telechargementSimule("pack-progress", (pct): LegalPackInstallProgress => ({
        percent: pct,
        phase: pct >= 100 ? "done" : pct < 70 ? "download" : pct < 90 ? "decompress" : "index",
        bytesDownloaded: Math.round((total * Math.min(pct, 70)) / 70),
        totalBytes: total,
        version: "2026.11.20",
      }));
      etat.pack = { version: "2026.11.20", installedAt: new Date().toISOString() };
      return { status: "installed", jurisdictionId: "FR", packId: "fr-apercu", version: "2026.11.20", previousVersion: null, activeDir: `${etat.dataRoot}/legal-packs/FR` };
    },
    checkLegalKnowledgeUpdate: async () => ({
      currentVersion: etat.pack?.version ?? null,
      updateAvailable: etat.pack === null,
      targetVersion: "2026.11.20",
      totalBytes: 3.6 * GO,
      updatesAllowed: etat.licence,
    }),
    chooseStorage: async (request?: StorageChoiceRequest) => {
      await attendre(latence * 3);
      const requis = request?.chatModel && typeof request.chatModel === "object" ? 12 * GO : 3.3 * GO;
      switch (s.refusStockage) {
        case "annule":
          return { configured: false, canceled: true };
        case "insufficient-space":
          return {
            configured: false,
            code: "insufficient-space",
            availableBytes: s.espaceLibre,
            requiredBytes: requis,
          };
        case "not-writable":
          return { configured: false, code: "not-writable" };
        case "cloud-synced":
          return { configured: false, code: "cloud-synced" };
        case "symlink":
          return { configured: false, code: "symlink" };
        case "trial-profile":
        case "probe-mode":
        case "outside-home":
        case "missing":
        case "unknown":
          return { configured: false, code: s.refusStockage };
        case "aucun": {
          // Comme le harnais de captures : `alerte=cloud-sync` fait choisir d'abord un dossier iCloud, puis un sain.
          choixStockage += 1;
          const racine = s.alertes.includes("cloud-sync") && choixStockage === 1 ? CHEMIN_ICLOUD_APERCU : CHEMIN_DONNEES_APERCU;
          etat.stockageConfigure = true;
          etat.dataRoot = racine;
          return { configured: true, dataRoot: racine, restarted: false };
        }
      }
    },
    getOnboardingState: async () => {
      await lent();
      // Scénario « base existante » : accueil terminé (base présente et charte finalisée).
      return { initialized: s.baseInitialisee, baseExists: s.baseInitialisee, charterFinalized: s.baseInitialisee, restoreRequired: false, trialMode: s.modeEssai };
    },
    startLocalServices: async () => {
      await attendre(latence * 4);
      if (!etat.servicesDemarres) {
        etat.servicesDemarres = true;
        if (etat.phrase === "absent") {
          etat.phrase = "pending";
          emetteur.emettre("recovery-status", undefined);
        }
      }
      return { ready: true };
    },
    // Aperçu : aucune base sans clé simulée, la restauration n'est jamais attendue.
    restoreFromPhrase: async () => {
      await lent();
      return { restored: false, reason: "not_needed" as const };
    },
    getSetupMnemonic: async () => {
      await lent();
      return etat.phrase === "pending" ? PHRASE_APERCU : null;
    },
    getSetupMnemonicStatus: async () => etat.phrase,
    copySetupMnemonic: async () => {
      console.info("[aperçu] copie simulée : la phrase fictive n'est pas mise dans le presse-papiers.");
      return { copied: etat.phrase === "pending" };
    },
    acknowledgeRecoveryUnavailable: async () => undefined,
    onRecoveryStatusChanged: (callback) => emetteur.on("recovery-status", callback),
    ackSetupMnemonic: async () => {
      await lent();
      etat.phrase = "confirmed";
    },
    saveRecoveryPhrase: async () => ({ saved: true, path: "/Users/apercu/Documents/phrase-praxia-APERCU.txt (non écrit)" }),
    // Charte (P5) : acceptation gardée en mémoire du navigateur, horodatée ici comme le ferait le processus principal.
    // Comme le principal : l'acceptation ne vaut que pour la version et l'empreinte du texte affiché.
    getCharterAcceptance: async (current) =>
      charteAcceptee && charteAcceptee.version === current.version && charteAcceptee.textSha256 === current.textSha256
        ? charteAcceptee
        : null,
    acceptCharter: async (input) => {
      charteAcceptee = { ...input, acceptedAt: new Date().toISOString() };
      return charteAcceptee;
    },
    revokeCharter: async () => {
      if (!charteAcceptee) return { revoked: false, reason: "none" as const };
      charteAcceptee = null;
      return { revoked: true };
    },
    finalizeCharter: async () => ({ finalized: charteAcceptee !== null }),
    saveCharterCopy: async () =>
      charteAcceptee ? { saved: true, path: "/Users/apercu/Documents/charte-praxia-APERCU.pdf (non écrit)" } : { saved: false, reason: "not_accepted" as const },
    activateLicense: async (key) => {
      await lent();
      if (key.trim().toUpperCase().includes("INVALIDE")) {
        return { valid: false, status: "invalid", offlineGrace: false, updatesAllowed: false, tier: "standard", error: "Clé de licence invalide (aperçu)." };
      }
      etat.licence = true;
      etat.email = "camille.exemple@cabinet-exemple.invalid";
      return licenceResultat();
    },
    getLicenseStatus: async () => {
      await lent();
      return licenceResultat();
    },
    loginAndActivateLicense: async (email, _password, totpCode) => {
      await attendre(latence * 3);
      const e = email.toLowerCase();
      if (e.includes("refus")) return { ok: false, error: "invalid_credentials" };
      if (e.includes("totp") && !totpCode) return { ok: false, error: "totp_required" };
      if (e.includes("sanslicence")) return { ok: false, error: "no_license" };
      if (e.includes("siege")) return { ok: false, error: "seat_in_use" };
      etat.licence = true;
      etat.email = email;
      return { ok: true, cabinetName: "Cabinet Exemple (aperçu)" };
    },
    getStorageHealth: async (racine) => {
      await attendre(latence * 2);
      // L'alerte iCloud ne vaut que pour le dossier iCloud ; les autres valent pour tout dossier.
      const alertes = s.alertes.filter((a) => a !== "cloud-sync" || racine === CHEMIN_ICLOUD_APERCU);
      const detail: Record<string, string> = {
        "cloud-sync": "Ce dossier semble synchronisé avec iCloud Drive (aperçu).",
        "filevault-off": "FileVault est désactivé sur ce Mac (aperçu).",
        "external-volume": "Ce dossier est sur un disque externe (aperçu).",
      };
      return {
        freeBytes: s.espaceLibre,
        homeFreeBytes: s.espaceLibre,
        sameVolumeAsHome: true,
        warnings: alertes.map((kind) => ({ kind, detail: detail[kind] ?? kind })),
      };
    },
    onLegalPackInstallProgress: (callback) => emetteur.on("pack-progress", callback),
    ensureDefaultModel: () => installerModele(recommande.ollamaPullId),
    installModel: (modelId) => installerModele(modelId),
    removeDefaultModel: async () => ({ removed: true, model: recommande.ollamaPullId }),
    removeModel: async (modelId) => {
      if (modelId === etat.modeleActif) throw new Error("Aperçu : le modèle actif ne peut pas être supprimé.");
      etat.modelesInstalles = etat.modelesInstalles.filter((m) => m !== modelId);
      return { removed: true, model: modelId };
    },
    pickCaseDocuments: async () => {
      console.info("[aperçu] sélecteur de pièces natif simulé : annulé (aucun fichier réel n'est lu).");
      return { canceled: true, paths: [] };
    },
    onModelInstallProgress: (callback) => emetteur.on("model-progress", callback),
    onLegalPackUpdateAvailable: (callback) => emetteur.on("pack-update", callback),
    onAppUpdateState: (callback) => emetteur.on("app-update", callback),
    checkAppUpdate: async () => {
      emetteur.emettre("app-update", { status: "none" });
    },
    installAppUpdate: async () => undefined,
    getReleaseNotes: async () => ({
      releases: [
        { version: "0.1.8", date: "2026-11-20", notes: ["Note de version fictive du mode aperçu."] },
        { version: "0.1.7", date: "2026-11-02", notes: ["Deuxième note fictive."] },
      ],
    }),
    getLegalApiHealth: async () => {
      await lent();
      return santeBibliotheque(s);
    },
    getLocalLegalPackRemovalStatus: async () => ({ present: etat.pack !== null, bytes: etat.pack ? 3.6 * GO : 0, canRemove: false, reason: "pack_still_used" }),
    removeLocalLegalPack: async () => ({ status: "nothing_to_remove" }),
    onPerformanceState: (callback) => {
      const t = setTimeout(
        () => callback({ level: "optimal", contextLength: etat.contextLength, reason: "Aperçu : mémoire simulée.", advices: [], otherAppsBytes: 2.4 * GO }),
        latence,
      );
      return () => clearTimeout(t);
    },
    getPerfDetail: async () => ({
      usedBytes: 14.2 * GO,
      totalBytes: s.ramGo * GO,
      swapUsedBytes: 0,
      topApps: [
        { name: "Navigateur (aperçu)", pid: 101, rssBytes: 1.8 * GO },
        { name: "Traitement de texte (aperçu)", pid: 102, rssBytes: 0.6 * GO },
      ],
    }),
    quitApp: async () => ({ ok: false, cancelled: true }),
    onLibraryNewVersion: (callback) => emetteur.on("library-version", callback),
    onOpenLibraryChangelog: (callback) => emetteur.on("library-changelog", callback),
    getLibraryReleaseNotes: async () => null,
    getNotifyPreference: async () => ({ notifyOnLibraryUpdate: etat.notifierBibliotheque }),
    setNotifyPreference: async (enabled) => {
      etat.notifierBibliotheque = enabled;
      return { notifyOnLibraryUpdate: enabled };
    },
    dismissLibraryBanner: async () => ({ ok: true }),
    downloadAuditLog: async () => ({ saved: false, reason: "Aperçu : aucun fichier n'est écrit." }),
    getUninstallPreview: async () => ({
      confirmationPhrase: "SUPPRIMER PRAXIA",
      selectedBytes: 0,
      selectedSizeLabel: "0 Go",
      targets: [],
      warnings: ["Aperçu : la désinstallation n'est jamais exécutée dans le navigateur."],
    }),
    confirmUninstall: async () => ({ started: false, reason: "Aperçu : désinstallation désactivée." }),
    oauthMicrosoftConfigured: async () => false,
    oauthMicrosoft: () => refusNonSimule("la connexion Microsoft"),
    oauthGoogleConfigured: async () => false,
    oauthGoogle: () => refusNonSimule("la connexion Google"),
    oauthCancel: async () => undefined,
    getVaultStatus: async () =>
      etat.stockageConfigure ? { available: true, chunkCount: 1284, totalBytes: 0.4 * GO, updatedAt: "2026-11-24T18:00:00.000Z" } : { available: false, reason: "Aperçu : coffre non créé." },
    vaultBackup: async () => ({ ok: false, reason: "Aperçu : aucune sauvegarde réelle." }),
    vaultRestore: async () => ({ ok: false, reason: "Aperçu : aucune restauration réelle." }),
    onLocked: (callback) => emetteur.on("locked", callback),
    onLicenseInvalidated: (callback) => emetteur.on("license-invalidated", callback),
    unlock: async () => {
      await attendre(latence * 3);
      if (s.touchId === "annule") return { ready: false, canceled: true };
      if (s.touchId === "indisponible") throw new Error("Touch ID n'est pas disponible sur ce Mac (aperçu).");
      return { ready: true };
    },
    link: {
      getInfo: async () => infoLien(),
      hostEnable: async () => ({ ok: false, reason: "Aperçu : Praxia Link non simulé." }),
      hostDisable: async () => ({ ok: true, info: infoLien() }),
      pair: async () => ({ ok: false, reason: "Aperçu : aucun hôte de cabinet n'est joignable dans le navigateur." }),
      disconnect: async () => ({ ok: true, info: infoLien() }),
      testConnection: async () => ({ ok: false, reason: "Aperçu : aucun hôte." }),
      hostRegenerateInvite: async () => ({ ok: false, reason: "Aperçu : Praxia Link non simulé." }),
      hostPatchChannels: async () => ({ ok: true, info: infoLien() }),
    },
  };

  return { pont, etat, emetteur, verrouiller: () => emetteur.emettre("locked", undefined) };
}

/** Clés lues par React, les promesses ou les outils sans être des méthodes du pont : jamais signalées. */
const CLES_SILENCIEUSES = new Set(["then", "toJSON", "$$typeof", "constructor", "asymmetricMatch", "nodeType"]);

export interface JournalNonSimule {
  appels: string[];
}

/**
 * Proxy du pont : une méthode inconnue du preload renvoie une fonction qui journalise clairement et rejette avec
 * une erreur lisible (pas de blocage silencieux). La détection `typeof bridge.x === "function"` reste vraie pour ces
 * clés : c'est voulu, l'appel échoue bruyamment au lieu de masquer une méthode que le renderer croit présente.
 */
export function envelopperPont<T extends object>(cible: T, journal: JournalNonSimule, prefixe = "window.praxia"): T {
  return new Proxy(cible, {
    get(target, prop, receiver) {
      if (typeof prop === "symbol" || prop in target) {
        const v = Reflect.get(target, prop, receiver) as unknown;
        if (v && typeof v === "object" && !Array.isArray(v)) return envelopperPont(v as object, journal, `${prefixe}.${String(prop)}`);
        return v;
      }
      if (CLES_SILENCIEUSES.has(prop)) return undefined;
      const nom = `${prefixe}.${prop}`;
      return (..._args: unknown[]) => {
        journal.appels.push(nom);
        const message = `Aperçu : méthode du pont non simulée : ${nom}(). Ajoutez-la à renderer/apercu/pont-simule.ts.`;
        console.error(`[aperçu] ${message}`);
        return Promise.reject(new Error(message));
      };
    },
  });
}

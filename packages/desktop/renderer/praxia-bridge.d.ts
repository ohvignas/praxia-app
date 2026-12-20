// Déclaration TypeScript du pont `window.praxia` exposé par le preload Electron
// (cf. packages/desktop/electron/preload.ts). On ne déclare ici QUE les méthodes
// consommées par le renderer ; les types de retour reflètent ceux du preload.
//
// `praxia` est optionnel : en dev navigateur (`pnpm dev`) et dans les tests jsdom,
// le pont natif est absent (contextBridge n'existe pas hors Electron).

import type { OnlineProviderId, ProviderAckId, ProviderKeyTestOutcome } from "@praxia/model-selector/public";

/** Acceptation horodatée de la charte, telle qu'enregistrée par le processus principal. */
export interface CharterAcceptanceRecord {
  name: string;
  acceptedAt: string;
  version: string;
  textSha256: string;
}

export type JurisdictionId = "FR" | "CA-FED" | "CA-QC" | "US-FED" | "US-CA" | "US-NY";

export interface StorageUsageInfo {
  totalBytes: number;
  totalLabel: string;
  modelsBytes: number;
  modelsLabel: string;
  dataBytes: number;
  dataLabel: string;
}

export type HealthLevel = "optimal" | "tendu" | "bride";

/** État de santé mémoire poussé par le main (miroir du DTO preload + advisor). */
export interface PerformanceState {
  level: HealthLevel;
  contextLength: number;
  reason: string;
  advices: string[];
  otherAppsBytes: number;
}

/** Une application tierce et sa mémoire (RSS agrégé, estimation — cf. process-monitor). */
export interface AppUsage {
  name: string;
  pid: number;
  rssBytes: number;
}

/** Détail perf temps réel servi par `getPerfDetail` (courbe RAM + apps gourmandes). */
export interface PerfDetail {
  usedBytes: number;
  totalBytes: number;
  swapUsedBytes: number;
  topApps: AppUsage[];
}

export interface StorageInfo {
  configured: boolean;
  dataRoot: string | null;
  /** RAM totale réelle (Go). Optionnel : absent des payloads antérieurs. */
  totalRamGb?: number;
  /** Id Ollama du modèle de chat EFFECTIF (choix persisté > reco RAM). Optionnel : absent des payloads antérieurs. */
  modelId?: string;
  modelName: string;
  modelSize: string;
  embeddingName: string;
  embeddingSize: string;
  requiredSpace: string;
  /** num_ctx effectif. Optionnel : absent des anciens builds. */
  contextLength?: number;
  /** Espace réel occupé sur disque. null si stockage non configuré. */
  usage: StorageUsageInfo | null;
}

export interface LegalKnowledgeStatus {
  selectedJurisdictionId: JurisdictionId | null;
  selectedAt: string | null;
  lastUpdateCheckAt: string | null;
  /** Dernière version de bandeau « nouveautés » fermée (absent des payloads antérieurs). */
  dismissedBannerVersion?: string | null;
  /** Préférence de notification des MAJ bibliothèque (absent des payloads antérieurs). */
  notifyOnLibraryUpdate?: boolean;
  repositoryConfigured: boolean;
  storageConfigured: boolean;
  pack:
    | null
    | { status: "not_installed"; jurisdictionId: JurisdictionId }
    | {
        status: "installed";
        jurisdictionId: JurisdictionId;
        packId: string;
        version: string;
        installedAt: string;
        activeDir: string;
        previousVersion: string | null;
        generatedAt?: string;
        coverage?: {
          label: string;
          canonicalNotice: string;
          jurisdictions: JurisdictionId[];
          sourceKinds: Array<
            "statute" | "case_law" | "regulation" | "administrative_guidance" | "convention" | "constit"
          >;
        };
        sourceSnapshot?: Array<{
          sourceId: string;
          checkedAt: string;
          upstreamVersion: string;
        }>;
        /** Volumes par source (manifests récents uniquement — dégrader proprement si absent). */
        sourceStats?: Array<{ sourceId: string; documents: number; bytes: number }>;
      };
}

export type LegalKnowledgeInstallResult =
  | {
      status: "skipped";
      reason:
        | "not_selected"
        | "storage_not_configured"
        | "repository_not_configured"
        | "updates_not_entitled"
        | "insufficient_disk"
        /** Bibliothèque juridique en ligne en service : le pack local n'est plus téléchargé. */
        | "online_library";
      /** Détail lisible (ex. Go requis vs libres pour insufficient_disk). */
      detail?: string;
    }
  | { status: "current"; jurisdictionId: JurisdictionId; version: string; reason: string }
  | {
      status: "installed";
      jurisdictionId: JurisdictionId;
      packId: string;
      version: string;
      previousVersion: string | null;
      activeDir: string;
    };

export type ChooseStorageResult =
  | { configured: true; dataRoot: string; restarted: boolean }
  | { configured: false; canceled: true }
  | {
      configured: false;
      /** Raison typée (spec #643 §3.3) : le renderer en tire une phrase fixe ; le principal n'envoie aucune phrase. */
      code: StorageRefusalCode;
      availableBytes?: number;
      requiredBytes?: number;
    };

/** Raisons typées d'un refus d'emplacement (cf. electron/storage-policy.ts). */
export type StorageRefusalCode =
  | "trial-profile"
  | "probe-mode"
  | "insufficient-space"
  | "not-writable"
  | "cloud-synced"
  | "symlink"
  | "outside-home"
  | "missing"
  | "unknown";

/** Modèle choisi à l'accueil, transmis au choix du dossier : le main en déduit l'espace exigé. */
export type StorageChoiceRequest = { chatModel: "online" } | { chatModel: "skipped" } | { chatModel: { modelId: string } };

/** Base déjà initialisée dans le dossier configuré ? (IPC praxia:onboarding-state) */
export interface OnboardingState {
  /** Accueil terminé : base présente ET charte finalisée. */
  initialized: boolean;
  /** Base présente dans le dossier de données (créée avant la charte). Absent sur un ancien principal. */
  baseExists?: boolean;
  /** Charte acceptée et finalisée. Absent sur un ancien principal. */
  charterFinalized?: boolean;
  /** Base présente sans clé sur ce Mac : restauration par la phrase de récupération. Absent sur un ancien principal. */
  restoreRequired?: boolean;
  trialMode: boolean;
}

/** Restauration par la phrase (IPC praxia:restore-from-phrase). */
export type RestorePhraseResult =
  | { restored: true; servicesStarted: boolean }
  | { restored: false; reason: "not_needed" | "invalid_phrase" | "not_opened" | "services_failed" | "salt_missing" };

export interface LicenseActivationResult {
  valid: boolean;
  status: string;
  seat?: number;
  offlineGrace: boolean;
  updatesAllowed: boolean;
  tier: "standard" | "premium";
  error?: string;
}

export interface AccountIdentity {
  email: string | null;
  seat: number | null;
  status: string;
}

export interface SecurityState {
  biometricAvailable: boolean;
  autoLockEnabled: boolean;
  idleLockMinutes: number;
  defaultIdleLockMinutes: number;
}

export interface ContextLengthState {
  /** num_ctx effectif actuel (passé à Ollama au dernier spawn). */
  contextLength: number;
  /** Reco adaptative-RAM (défaut sans override). */
  recommended: number;
  /** Plafond « sûr » du curseur (au-delà = déblocage explicite « déconseillé »). */
  maxSafe: number;
  /** Plancher utile. */
  floor: number;
  /** Plafond absolu sélectionnable une fois débloqué. */
  absoluteMax: number;
}

export interface PremiumLlmState {
  consent: boolean;
  premium: boolean;
}

export interface McpConnectorInfo {
  id: string;
  label: string;
  description: string;
}

export interface McpConnectorsState {
  connectors: McpConnectorInfo[];
  enabled: string[];
}

export interface McpExternalAccessInfo {
  unlocked: boolean;
  cabinetServerAvailable: boolean;
  backendPort: number;
  sseUrl: string;
  sseEnabled: boolean;
  hasToken: boolean;
  tokenFingerprint: string | null;
  tokenCreatedAt: string | null;
  dataDir: string | null;
  stdioServerPath: string | null;
  internalConnectorEnabled: boolean;
  anonymizeEgress: boolean;
  docsPath: string;
}

export type OpenPortalResult =
  | { opened: true }
  | { opened: false; reason: "invalid_url" | "blocked" | "canceled" };

export interface LegalPackUpdateAvailable {
  jurisdictionId: string;
  targetVersion: string;
  totalBytes: number;
}

export interface ReleaseNoteHighlight {
  kind: "code" | "case_law";
  label: string;
  added: number;
  updated: number;
  removed: number;
  items: string[];
  overflow: number;
}

export interface ReleaseNoteSource {
  sourceId: string;
  label: string;
  added: number;
  updated: number;
  removed: number;
  highlights: ReleaseNoteHighlight[];
}

export interface ReleaseNotes {
  packId: string;
  jurisdictionId: string;
  version: string;
  fromVersion: string;
  generatedAt: string;
  totals: { added: number; updated: number; removed: number };
  sources: ReleaseNoteSource[];
}

export interface LibraryNewVersion {
  jurisdictionId: string;
  version: string;
  releaseNotes: ReleaseNotes | null;
}

export interface LegalPackUpdateCheck {
  currentVersion: string | null;
  updateAvailable: boolean;
  targetVersion: string | null;
  totalBytes: number;
  updatesAllowed: boolean;
}

/** Pack juridique local encore présent sur ce poste, et suppression proposable ou non. */
export interface LocalLegalPackRemovalStatus {
  present: boolean;
  /** Espace récupéré par la suppression (octets). */
  bytes: number;
  canRemove: boolean;
  /** `pack_still_used` : le pack local sert encore ; `online_not_working` : la recherche en ligne ne fonctionne pas ici. */
  reason?: "pack_still_used" | "online_not_working";
}

export type LocalLegalPackRemovalResult =
  | { status: "removed"; bytes: number }
  | { status: "nothing_to_remove" }
  | { status: "refused"; reason: string; alreadyRemoved?: number };

/** État du serveur juridique en ligne (`praxia-legal-api`, `GET /health`), relayé par le main. */
export interface LegalApiSourceStatus {
  id: string;
  lastUpdate: string | null;
  documents: number | null;
  coveragePercent: number | null;
  /** Présente dans la base signée servie ; `null` si le serveur ne le dit pas. */
  served: boolean | null;
}

export interface LegalApiHealth {
  ok: boolean;
  phase: "starting" | "loading" | "ready" | "error" | "unknown";
  baseVersion: string | null;
  builtAt: string | null;
  sourceKind: string | null;
  docCount: number | null;
  sources: LegalApiSourceStatus[] | null;
}

export type LegalApiHealthResult =
  | { kind: "ok"; checkedAt: string; latencyMs?: number; health: LegalApiHealth }
  | { kind: "offline"; checkedAt: string }
  | { kind: "error"; checkedAt: string; reason: "http" | "invalid_response" | "disabled" };

export interface AppUpdateState {
  status: "checking" | "available" | "none" | "downloading" | "downloaded" | "error";
  version?: string;
  percent?: number;
  /** Notes de release portées par le feed d'auto-update (hors-ligne, sans requête portail). */
  notes?: string[];
}

/** Une entrée de l'historique des nouveautés de l'app (servie par le portail). */
export interface ReleaseNote {
  version: string;
  date: string | null;
  notes: string[];
}

export interface ModelInstallProgress {
  model: string;
  status: string;
  percent?: number;
  completed?: number;
  total?: number;
}

/** Santé de l'emplacement de stockage (onboarding step Stockage). */
export interface StorageHealth {
  freeBytes: number;
  /** Espace libre du disque du dossier personnel (modèle d'anonymisation) ; null si non mesuré. */
  homeFreeBytes: number | null;
  /** Même disque que le dossier personnel ? null si inconnu. */
  sameVolumeAsHome: boolean | null;
  warnings: { kind: "cloud-sync" | "filevault-off" | "external-volume"; detail: string }[];
}

/** Résultat de la connexion compte portail + activation licence (step Compte). */
export interface LoginActivationResult {
  ok: boolean;
  error?: "invalid_credentials" | "totp_required" | "no_license" | "network" | "seat_in_use" | "unknown";
  cabinetName?: string;
}

/** Progression d'installation du pack juridique (phases : download → decompress → index → done, ou error). */
export interface LegalPackInstallProgress {
  percent: number;
  phase: string;
  /** Progression continue du download (cumul octets / total du plan). */
  bytesDownloaded?: number;
  totalBytes?: number;
  /** Phase « error » uniquement : cause lisible (ex. espace disque insuffisant). */
  message?: string;
  /** Version réelle du manifeste en cours d'installation (ex. « 2026.06.04 »). */
  version?: string;
}

export type PraxiaLinkRole = "standalone" | "host" | "client";

export interface PraxiaLinkChannels {
  tailscale: boolean;
  lan: boolean;
}

export interface LinkTailscaleStatus {
  installed: boolean;
  online: boolean;
  dnsName?: string;
  tailnetName?: string;
}

export interface LinkTailscaleServeStatus {
  active: boolean;
  port?: number;
  funnelEnabled: boolean;
}

export type PraxiaLinkConnectionStatus =
  | "standalone"
  | "locked"
  | "connected"
  | "disconnected"
  | "host_ready"
  | "host_disabled";

/** État Praxia Link (mode autonome/hôte/client) — DTO IPC (cf. `praxia-link-info.ts`). */
export interface PraxiaLinkInfo {
  role: PraxiaLinkRole;
  unlocked: boolean;
  connectionStatus: PraxiaLinkConnectionStatus;
  docsPath: string;
  hostName?: string;
  hostUrl?: string;
  preferredChannel?: "auto" | "tailscale" | "lan";
  pairedAt?: string;
  enabled?: boolean;
  deviceName?: string;
  channels?: PraxiaLinkChannels;
  strictApproval?: boolean;
  inviteCode?: string;
  /** Invitation « CODE.EMPREINTE » à transmettre au poste client (hôte uniquement). */
  invitation?: string;
  inviteExpiresAt?: string;
  tailscale?: LinkTailscaleStatus;
  serve?: LinkTailscaleServeStatus;
  hostStateConfigured?: boolean;
  lanBindAddress?: string;
  lanPort?: number;
}

export type PraxiaLinkPairInput =
  | { hostUrl: string; inviteCode: string }
  | {
      hostName: string;
      hostUrls: { tailscale?: string; lan?: string };
      deviceToken: string;
      certPin: string;
      preferredChannel?: "auto" | "tailscale" | "lan";
    };

/** État de la clé d'un fournisseur en ligne. Jamais la clé : hasKey + « …abcd » au plus. */
export interface OnlineProviderKeyState {
  providerId: OnlineProviderId;
  hasKey: boolean;
  keyHint: string | null;
  /** true : clé gardée dans la mémoire du principal, versée à la base chiffrée à l'ouverture du coffre. */
  staged: boolean;
  /** Infomaniak seulement : identifiant de produit retenu ; null = à saisir. Absent pour les autres fournisseurs. */
  productId?: string | null;
  /** Réponse de `setKey` (clé sans identifiant) : produits du compte lus chez le fournisseur ; vide = saisie manuelle. */
  products?: Array<{ productId: string; name: string | null; account: string | null }>;
}

export interface OnlineProvidersState {
  /** Backend prêt (coffre ouvert). */
  ready: boolean;
  /** Vue GET /v1/settings/ai-model (AiModelSettingsView du serveur) ; null tant que le coffre est fermé. */
  settings: unknown;
  staged: OnlineProviderKeyState[];
  /**
   * Clé qui n'a pas pu être effacée (`clear`) ou enregistrée (`save`). `keyPresent` : état réel ; effacement non
   * confirmé : `true` (jamais « pas de clé »). Fournisseur interdit tant que l'effacement n'est pas versé.
   */
  failures: OnlineProviderFailureView[];
}

export interface OnlineProviderFailureView {
  providerId: OnlineProviderId;
  kind: "clear" | "save";
  keyPresent: boolean | null;
}

/** Résultat de « Réessayer » : identifiants et codes d'erreur seulement. */
export interface OnlineProviderFlushResult {
  flushed: OnlineProviderId[];
  failed: OnlineProviderId[];
  errors: Array<{ providerId: OnlineProviderId; kind: "clear" | "save" | "acks"; code: string }>;
}

export interface OnlineProviderKeyTestResult {
  ok: boolean;
  /** ok / clé refusée / réseau / quota / inconnu. */
  outcome: ProviderKeyTestOutcome;
  message: string;
}

export type OnlineProviderSelection =
  | { mode: "local" }
  | { mode: "online"; providerId: OnlineProviderId; modelId: string; consent: true };

/** Canaux `praxia:online-providers:*` (electron/online-provider-ipc.ts). */
export interface OnlineProvidersBridge {
  list(): Promise<OnlineProvidersState>;
  /** `productId` : Infomaniak seulement (entier en chiffres). `apiKey` peut manquer pour corriger le seul identifiant. */
  setKey(input: { providerId: OnlineProviderId; apiKey?: string; productId?: string }): Promise<OnlineProviderKeyState>;
  clearKey(input: { providerId: OnlineProviderId }): Promise<OnlineProviderKeyState>;
  testKey(input: { providerId: OnlineProviderId }): Promise<OnlineProviderKeyTestResult>;
  /** Corps AiModelModelsResult du serveur (liste rafraîchie par l'API `/models` du fournisseur). */
  refreshModels(input: { providerId: OnlineProviderId }): Promise<unknown>;
  verifyCustomModel(input: { providerId: OnlineProviderId; modelId: string }): Promise<unknown>;
  setAcks(input: { providerId: OnlineProviderId; acks: ProviderAckId[] }): Promise<{
    providerId: OnlineProviderId;
    acks: ProviderAckId[];
    staged: boolean;
  }>;
  /** Corps AiModelSettingsView du serveur ; refusé tant que les cases ne sont pas toutes cochées. */
  select(input: OnlineProviderSelection): Promise<unknown>;
  retry(): Promise<OnlineProviderFlushResult>;
  openCreateKey(input: { providerId: OnlineProviderId }): Promise<{ opened: true } | { opened: false; reason: "canceled" | "refused" }>;
}

export interface PraxiaBridge {
  /** Fournisseurs d'IA en ligne (U7). Optionnel : absent en dev navigateur/jsdom. */
  onlineProviders?: OnlineProvidersBridge;
  getStorageInfo(): Promise<StorageInfo>;
  chooseStorage(request?: StorageChoiceRequest): Promise<ChooseStorageResult>;
  /** Base déjà initialisée ? Optionnel : absent en dev navigateur/jsdom et sur les anciens builds. */
  getOnboardingState?(): Promise<OnboardingState>;
  getLegalKnowledgeStatus(): Promise<LegalKnowledgeStatus>;
  setLegalJurisdiction(jurisdictionId: JurisdictionId): Promise<LegalKnowledgeStatus>;
  installLegalKnowledge(): Promise<LegalKnowledgeInstallResult>;
  /** On-demand (non-gated) check for a newer legal pack + subscription entitlement. */
  checkLegalKnowledgeUpdate?(): Promise<LegalPackUpdateCheck>;
  /** État du serveur juridique en ligne (sonde `GET /health`, sans jeton). Ne lève jamais. */
  getLegalApiHealth?(): Promise<LegalApiHealthResult>;
  /** Pack juridique local encore présent ? Suppression proposable ? (lecture seule) */
  getLocalLegalPackRemovalStatus?(): Promise<LocalLegalPackRemovalStatus>;
  /** Supprime le pack juridique local (aucun argument : chemin résolu et vérifié par le processus principal). */
  removeLocalLegalPack?(): Promise<LocalLegalPackRemovalResult>;
  startLocalServices(): Promise<{ ready: true } | { ready: false; reason: "restore_required" }>;
  /** Base présente sans clé : restauration par la phrase de récupération (24 mots). Phrase jamais journalisée. */
  restoreFromPhrase?(phrase: string): Promise<RestorePhraseResult>;
  ensureDefaultModel(): Promise<{ status: "installed"; model: string; displayName: string }>;
  /** Installe un modèle précis du catalogue (allowlist côté main). Optionnel
   *  comme les autres méthodes récentes : absent en dev navigateur/jsdom. */
  installModel?(modelId: string): Promise<{ status: "installed"; model: string; displayName: string }>;
  /** Supprime un modèle précis du catalogue (jamais le modèle actif — refus côté main). */
  removeModel?(modelId: string): Promise<{ removed: true; model: string }>;
  onModelInstallProgress(callback: (progress: ModelInstallProgress) => void): () => void;
  /** Phrase de récupération en attente de confirmation (lecture répétable), ou null. Ne jamais la journaliser. */
  getSetupMnemonic(): Promise<string | null>;
  /**
   * État de la phrase : `pending` (à confirmer), `confirmed`, `unavailable` (profil ancien : déjà présentée, plus
   * conservée), `unavailable-acknowledged` (même cas, pris en compte), `absent` (pas encore de coffre).
   * Optionnel : absent en dev navigateur/jsdom.
   */
  getSetupMnemonicStatus?(): Promise<"pending" | "confirmed" | "unavailable" | "unavailable-acknowledged" | "absent">;
  /** Copie la phrase en attente par le processus principal (sans la transmettre) ; effacée à 60 s ou à la fermeture. */
  copySetupMnemonic?(): Promise<{ copied: boolean }>;
  /** Profil ancien : prise d'acte que la phrase n'est plus affichable (jamais une confirmation). */
  acknowledgeRecoveryUnavailable?(): Promise<void>;
  /** Une phrase vient d'être créée (premier démarrage des services) : l'état est à relire. */
  onRecoveryStatusChanged?(callback: () => void): () => void;
  /** Seul appel qui efface la phrase en attente. Optionnel comme les autres méthodes récentes. */
  ackSetupMnemonic?(): Promise<void>;
  saveRecoveryPhrase(content: string): Promise<{ saved: boolean; path?: string }>;
  /** Acceptation horodatée de la charte enregistrée sur ce Mac, ou `null`. Optionnel : absent en dev navigateur/jsdom. */
  getCharterAcceptance?(current: { version: string; textSha256: string }): Promise<CharterAcceptanceRecord | null>;
  /** Enregistre l'acceptation ; l'horodatage est posé par le processus principal. */
  acceptCharter?(input: { name: string; version: string; textSha256: string }): Promise<CharterAcceptanceRecord>;
  /** Copie PDF de la charte acceptée, seulement si le texte est celui accepté. */
  /** « Annuler » de l'accueil : supprime l'acceptation, refusé une fois l'accueil terminé. */
  revokeCharter?(): Promise<{ revoked: boolean; reason?: "none" | "onboarding_done" }>;
  /** Fin de l'accueil : l'acceptation n'est plus révocable depuis l'app. */
  finalizeCharter?(): Promise<{ finalized: boolean }>;
  saveCharterCopy?(input: {
    sections: ReadonlyArray<{ title: string; body: string }>;
  }): Promise<{ saved: boolean; path?: string; reason?: "not_accepted" }>;
  activateLicense(key: string): Promise<LicenseActivationResult>;
  getLicenseStatus(): Promise<LicenseActivationResult>;
  /** Connexion compte praxia.illith.com + activation de la licence du membre.
   *  Optionnel comme les autres méthodes récentes : absent en dev navigateur/jsdom. */
  loginAndActivateLicense?(email: string, password: string, totpCode?: string): Promise<LoginActivationResult>;
  /** Santé de l'emplacement de stockage (espace, cloud-sync, FileVault, volume externe). */
  /** Dossier refusé (hors du dossier personnel…) : un code, jamais une phrase (spec #643 §3.3). */
  getStorageHealth?(path: string): Promise<StorageHealth | { ok: false; code: StorageRefusalCode }>;
  getAccountIdentity?(): Promise<AccountIdentity | null>;
  getSecurityState?(): Promise<SecurityState>;
  setAutoLockEnabled?(enabled: boolean): Promise<{ autoLockEnabled: boolean }>;
  setIdleLock?(minutes: number): Promise<{ idleLockMinutes: number }>;
  getContextLengthState?(): Promise<ContextLengthState>;
  setContextLength?(value: number): Promise<{ contextLength: number; reverted: boolean }>;
  getPremiumLlmState?(): Promise<PremiumLlmState>;
  setPremiumLlmConsent?(consent: boolean): Promise<PremiumLlmState>;
  mcp?: {
    getSettings(): Promise<McpConnectorsState>;
    setSettings(input: { enabled: string[] }): Promise<McpConnectorsState>;
    getExternalAccess?(): Promise<McpExternalAccessInfo>;
    setExternalSse?(input: { sseEnabled: boolean }): Promise<{ ok: true } | { ok: false; reason: string }>;
    generateExternalToken?(): Promise<
      | { ok: true; token: string; cursorConfig: string }
      | { ok: false; reason: string }
    >;
    revokeExternalToken?(): Promise<{ ok: true }>;
  };
  openPortal?(path: string): Promise<OpenPortalResult>;
  startPremiumCheckout?(): Promise<{ ok: boolean; reason?: string }>;
  /**
   * `directories` : chemins choisis qui sont des dossiers ; `missing` : chemins disparus depuis le choix (absents avec
   * un processus principal plus ancien).
   */
  pickCaseDocuments?(): Promise<{ canceled: boolean; paths: string[]; directories?: string[]; missing?: string[]; importGrant?: string }>;
  getVaultStatus?(): Promise<
    | { available: true; chunkCount: number; totalBytes: number; updatedAt: string | null }
    | { available: false; reason: string }
  >;
  vaultBackup?(): Promise<{ ok: true; chunkCount: number } | { ok: false; reason: string }>;
  vaultRestore?(): Promise<{ ok: true; backupKept: boolean } | { ok: false; reason: string }>;
  onLegalPackUpdateAvailable?(callback: (info: LegalPackUpdateAvailable) => void): () => void;
  /** Auto-update de l'app (electron-updater) : état poussé par le main (bandeau MAJ). */
  onAppUpdateState?(callback: (state: AppUpdateState) => void): () => void;
  checkAppUpdate?(): Promise<void>;
  installAppUpdate?(): Promise<void>;
  /** Historique des nouveautés de l'app (versions + notes). Fail-safe : `[]` hors-ligne. */
  getReleaseNotes?(): Promise<{ releases: ReleaseNote[] }>;
  /** Émis quand une nouvelle version de la bibliothèque est détectée (bandeau + changelog). */
  onLibraryNewVersion?(callback: (info: LibraryNewVersion) => void): () => void;
  /** Intention de navigation émise au clic sur la notif OS (ouvrir le changelog). */
  onOpenLibraryChangelog?(callback: (info: { version: string }) => void): () => void;
  /** Charge le changelog d'une version (lazy, si le bandeau ne l'a pas reçu). */
  getLibraryReleaseNotes?(version: string): Promise<ReleaseNotes | null>;
  getNotifyPreference?(): Promise<{ notifyOnLibraryUpdate: boolean }>;
  setNotifyPreference?(enabled: boolean): Promise<{ notifyOnLibraryUpdate: boolean }>;
  /** Mémorise la version de bandeau fermée (ne pas la ré-afficher). */
  dismissLibraryBanner?(version: string): Promise<{ ok: true }>;
  /** Progression d'installation du pack juridique (indicateur TopBar + step Prêt). */
  onLegalPackInstallProgress?(callback: (progress: LegalPackInstallProgress) => void): () => void;
  /** État de santé mémoire poussé périodiquement par le main (pastille de perf). */
  onPerformanceState?(cb: (s: PerformanceState) => void): () => void;
  /** Détail perf temps réel (RAM + apps gourmandes) — polled quand le panneau santé est ouvert. */
  getPerfDetail?(): Promise<PerfDetail>;
  /** Quitte une app tierce après confirmation native (perte de travail possible). */
  quitApp?(name: string): Promise<{ ok: boolean; cancelled?: boolean }>;
  /** Déclenche une notification native OS via le processus principal (Notification Electron).
   *  Optionnel : absent en dev navigateur/jsdom. */
  notifyNative?(payload: { title: string; body: string }): Promise<{ ok: boolean }>;
  /** Émis quand le verrou d'inactivité a coupé le backend (écran LockGate). */
  onLocked?(callback: () => void): () => void;
  /** Émis après revalidation périodique si le siège est révoqué ou pris ailleurs. */
  onLicenseInvalidated?(callback: () => void): () => void;
  /** Relance les services locaux après verrouillage (Touch ID compris). `canceled` : Touch ID refermé. */
  /** `reason: "charter_required"` : charte non finalisée, le principal refuse de démarrer les services hors accueil. */
  unlock?(): Promise<{ ready: true } | { ready: false; canceled: true } | { ready: false; reason: "charter_required" } | { ready: false; reason: "restore_required" }>;
  /** Praxia Link (hôte cabinet / poste client) — cf. `docs/ops/praxia-link-setup.md`. */
  link?: {
    getInfo(): Promise<PraxiaLinkInfo>;
    hostEnable(input: {
      deviceName?: string;
      bindAddress?: string;
      port?: number;
      channels?: { tailscale?: boolean; lan?: boolean };
      strictApproval?: boolean;
    }): Promise<
      | { ok: true; inviteToken: string; inviteCode: string; info: PraxiaLinkInfo; warning?: string }
      | { ok: false; reason: string }
    >;
    hostDisable(): Promise<{ ok: true; info: PraxiaLinkInfo }>;
    pair(
      input: PraxiaLinkPairInput,
    ): Promise<{ ok: true; info: PraxiaLinkInfo } | { ok: false; reason: string }>;
    disconnect(): Promise<{ ok: true; info: PraxiaLinkInfo }>;
    testConnection(): Promise<{ ok: true } | { ok: false; reason: string }>;
    hostRegenerateInvite(): Promise<
      | { ok: true; inviteToken: string; inviteCode: string; info: PraxiaLinkInfo }
      | { ok: false; reason: string }
    >;
    hostPatchChannels(input: {
      tailscale?: boolean;
      lan?: boolean;
      strictApproval?: boolean;
    }): Promise<{ ok: true; info: PraxiaLinkInfo } | { ok: false; reason: string }>;
  };
}

declare global {
  interface Window {
    praxia?: PraxiaBridge;
  }
}

export {};

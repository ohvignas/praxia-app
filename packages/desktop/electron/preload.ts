// Preload — expose un pont sécurisé entre le renderer (sandbox) et le main
// (Node). Le renderer NE peut PAS importer 'node:os' directement.
import { contextBridge, ipcRenderer } from "electron";
import type { IpcRendererEvent } from "electron";

import type { OAuthTokens } from "./email/microsoft-oauth";
import type { LicenseActivationResult } from "./license";
import type { AppUpdateState } from "./app-updater";
import type { LegalApiHealthResult } from "./legal-api-health";
import type { PraxiaLinkInfo } from "./praxia-link-info";
import type { OnboardingState } from "./onboarding-state";
import type { RestorePhraseResult } from "./restore-phrase-ipc";
import type { StorageChoiceRequest } from "./storage-choice";
import type { StorageRefusalCode } from "./storage-policy";
import type { StoredCharterAcceptance as CharterAcceptanceRecord } from "./charter-ipc";
import type {
  OnlineProviderKeyState,
  OnlineProviderKeyTestResult,
  OnlineProviderSelection,
  OnlineProvidersState,
  FlushResult,
} from "./online-provider-ipc";
import type { OnlineProviderId, ProviderAckId } from "@praxia/model-selector/public";

interface SystemInfo {
  platform: NodeJS.Platform;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  totalMemGb: number;
  osRelease: string;
  hostname: string;
}

interface AuditExport {
  filename: string;
  json: string;
}

interface ModelInfo {
  id: string;
  name: string;
  sizeLabel: string;
  description: string;
}

interface ModelInstallProgress {
  model: string;
  status: string;
  percent?: number;
  completed?: number;
  total?: number;
}

interface StorageUsageInfo {
  totalBytes: number;
  totalLabel: string;
  modelsBytes: number;
  modelsLabel: string;
  dataBytes: number;
  dataLabel: string;
}

interface StorageInfo {
  configured: boolean;
  dataRoot: string | null;
  /** RAM totale réelle (Go) — palier machine pour les cartes modèles du wizard. */
  totalRamGb: number;
  modelName: string;
  modelSize: string;
  embeddingName: string;
  embeddingSize: string;
  requiredSpace: string;
  /** num_ctx effectif du modèle de chat. */
  contextLength: number;
  /** Espace réel occupé sur disque. null si stockage non configuré. */
  usage: StorageUsageInfo | null;
}

interface BridgeConfig {
  baseUrl: string;
  token: string;
}

interface UninstallTarget {
  id: string;
  label: string;
  description: string;
  path: string;
  exists: boolean;
  bytes: number;
  sizeLabel: string;
  selected: boolean;
  optional: boolean;
  removalMode: "delete" | "empty-dir-only";
}

interface UninstallPreview {
  confirmationPhrase: "SUPPRIMER PRAXIA";
  selectedBytes: number;
  selectedSizeLabel: string;
  targets: UninstallTarget[];
  warnings: string[];
}

type JurisdictionId = "FR" | "CA-FED" | "CA-QC" | "US-FED" | "US-CA" | "US-NY";

type PraxiaLinkPairInput =
  | { hostUrl: string; inviteCode: string }
  | {
      hostName: string;
      hostUrls: { tailscale?: string; lan?: string };
      deviceToken: string;
      certPin: string;
      preferredChannel?: "auto" | "tailscale" | "lan";
    };

interface LegalKnowledgeStatus {
  selectedJurisdictionId: JurisdictionId | null;
  selectedAt: string | null;
  lastUpdateCheckAt: string | null;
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
      };
}

type LegalKnowledgeInstallResult =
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

interface LegalPackUpdateAvailable {
  jurisdictionId: string;
  targetVersion: string;
  totalBytes: number;
}

interface LegalPackUpdateCheck {
  currentVersion: string | null;
  updateAvailable: boolean;
  targetVersion: string | null;
  totalBytes: number;
  updatesAllowed: boolean;
}

interface ReleaseNoteHighlight {
  kind: "code" | "case_law";
  label: string;
  added: number;
  updated: number;
  removed: number;
  items: string[];
  overflow: number;
}

interface ReleaseNoteSource {
  sourceId: string;
  label: string;
  added: number;
  updated: number;
  removed: number;
  highlights: ReleaseNoteHighlight[];
}

interface ReleaseNotes {
  packId: string;
  jurisdictionId: string;
  version: string;
  fromVersion: string;
  generatedAt: string;
  totals: { added: number; updated: number; removed: number };
  sources: ReleaseNoteSource[];
}

interface LibraryNewVersion {
  jurisdictionId: string;
  version: string;
  releaseNotes: ReleaseNotes | null;
}

interface ReleaseNote {
  version: string;
  date: string | null;
  notes: string[];
}

interface AccountIdentity {
  email: string | null;
  seat: number | null;
  status: string;
}

interface SecurityState {
  biometricAvailable: boolean;
  autoLockEnabled: boolean;
  idleLockMinutes: number;
  defaultIdleLockMinutes: number;
}

interface ContextLengthState {
  /** num_ctx effectif actuel (passé à Ollama au dernier spawn). */
  contextLength: number;
  /** Reco adaptative-RAM (défaut sans override). */
  recommended: number;
  /** Plafond « sûr » du curseur (au-delà = déblocage explicite). */
  maxSafe: number;
  /** Plancher utile. */
  floor: number;
  /** Plafond absolu sélectionnable une fois débloqué. */
  absoluteMax: number;
}

interface PremiumLlmState {
  consent: boolean;
  premium: boolean;
}

type OpenPortalResult = { opened: true } | { opened: false; reason: "invalid_url" | "blocked" | "canceled" };

interface McpConnectorInfo {
  id: string;
  label: string;
  description: string;
}

interface McpConnectorsState {
  connectors: McpConnectorInfo[];
  enabled: string[];
}

interface McpExternalAccessInfo {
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

interface StorageHealth {
  freeBytes: number;
  homeFreeBytes: number | null;
  sameVolumeAsHome: boolean | null;
  warnings: { kind: "cloud-sync" | "filevault-off" | "external-volume"; detail: string }[];
}

type ChooseStorageResult =
  | { configured: true; dataRoot: string; restarted: boolean }
  | { configured: false; canceled: true }
  | { configured: false; code: StorageRefusalCode; availableBytes?: number; requiredBytes?: number };

interface LoginActivationResult {
  ok: boolean;
  error?: "invalid_credentials" | "totp_required" | "no_license" | "network" | "seat_in_use" | "unknown";
  cabinetName?: string;
}

interface LegalPackInstallProgress {
  percent: number;
  phase: string;
  /** Progression continue du download (cumul octets / total du plan). */
  bytesDownloaded?: number;
  totalBytes?: number;
}

interface PerformanceStateDto {
  level: "optimal" | "tendu" | "bride";
  contextLength: number;
  reason: string;
  advices: string[];
  otherAppsBytes: number;
}

interface AppUsageDto {
  name: string;
  pid: number;
  rssBytes: number;
}

interface PerfDetailDto {
  usedBytes: number;
  totalBytes: number;
  swapUsedBytes: number;
  topApps: AppUsageDto[];
}


/** Pack juridique local encore présent sur ce poste, et suppression proposable ou non. */
interface LocalLegalPackRemovalStatus {
  present: boolean;
  /** Espace récupéré par la suppression (octets). */
  bytes: number;
  canRemove: boolean;
  /** `pack_still_used` : le pack local sert encore ; `online_not_working` : la recherche en ligne ne fonctionne pas ici. */
  reason?: "pack_still_used" | "online_not_working";
}

type LocalLegalPackRemovalResult =
  | { status: "removed"; bytes: number }
  | { status: "nothing_to_remove" }
  | { status: "refused"; reason: string; alreadyRemoved?: number };

export interface PraxiaBridge {
  getSystemInfo(): Promise<SystemInfo>;
  notifyNative(payload: { title: string; body: string }): Promise<{ ok: boolean }>;
  getModelInfo(): Promise<ModelInfo>;
  getStorageInfo(): Promise<StorageInfo>;
  getBridgeConfig(): Promise<BridgeConfig>;
  getAccountIdentity(): Promise<AccountIdentity | null>;
  getSecurityState(): Promise<SecurityState>;
  setAutoLockEnabled(enabled: boolean): Promise<{ autoLockEnabled: boolean }>;
  setIdleLock(minutes: number): Promise<{ idleLockMinutes: number }>;
  getContextLengthState(): Promise<ContextLengthState>;
  setContextLength(value: number): Promise<{ contextLength: number; reverted: boolean }>;
  getPremiumLlmState(): Promise<PremiumLlmState>;
  setPremiumLlmConsent(consent: boolean): Promise<PremiumLlmState>;
  mcp: {
    getSettings(): Promise<McpConnectorsState>;
    setSettings(input: { enabled: string[] }): Promise<McpConnectorsState>;
    getExternalAccess(): Promise<McpExternalAccessInfo>;
    setExternalSse(input: { sseEnabled: boolean }): Promise<{ ok: true } | { ok: false; reason: string }>;
    generateExternalToken(): Promise<
      | { ok: true; token: string; cursorConfig: string }
      | { ok: false; reason: string }
    >;
    revokeExternalToken(): Promise<{ ok: true }>;
  };
  /** Fournisseurs d'IA en ligne (U7). La clé n'est JAMAIS renvoyée : hasKey + « …abcd » au plus. */
  onlineProviders: {
    list(): Promise<OnlineProvidersState>;
    /** `productId` : Infomaniak seulement (entier en chiffres). `apiKey` peut manquer pour corriger le seul identifiant. */
    setKey(input: { providerId: OnlineProviderId; apiKey?: string; productId?: string }): Promise<OnlineProviderKeyState>;
    clearKey(input: { providerId: OnlineProviderId }): Promise<OnlineProviderKeyState>;
    testKey(input: { providerId: OnlineProviderId }): Promise<OnlineProviderKeyTestResult>;
    refreshModels(input: { providerId: OnlineProviderId }): Promise<unknown>;
    verifyCustomModel(input: { providerId: OnlineProviderId; modelId: string }): Promise<unknown>;
    setAcks(input: { providerId: OnlineProviderId; acks: ProviderAckId[] }): Promise<{ providerId: OnlineProviderId; acks: ProviderAckId[]; staged: boolean }>;
    select(input: OnlineProviderSelection): Promise<unknown>;
    /** Reverse les clés, effacements et cases en attente (« Réessayer »). */
    retry(): Promise<FlushResult>;
    /** Page « Créer une clé » de la fiche, ouverte dans le navigateur du système (URL choisie par le principal). */
    openCreateKey(input: { providerId: OnlineProviderId }): Promise<{ opened: true } | { opened: false; reason: "canceled" | "refused" }>;
  };
  openPortal(path: string): Promise<OpenPortalResult>;
  startPremiumCheckout(): Promise<{ ok: boolean; reason?: string }>;
  getLegalKnowledgeStatus(): Promise<LegalKnowledgeStatus>;
  setLegalJurisdiction(jurisdictionId: JurisdictionId): Promise<LegalKnowledgeStatus>;
  installLegalKnowledge(): Promise<LegalKnowledgeInstallResult>;
  checkLegalKnowledgeUpdate(): Promise<LegalPackUpdateCheck>;
  /** `request` : modèle choisi à l'accueil ; le main en déduit l'espace exigé (sans argument : modèle effectif). */
  chooseStorage(request?: StorageChoiceRequest): Promise<ChooseStorageResult>;
  /** Base déjà initialisée dans le dossier configuré, et mode essai (processus principal). */
  getOnboardingState(): Promise<OnboardingState>;
  startLocalServices(): Promise<{ ready: true } | { ready: false; reason: "restore_required" }>;
  /** Base présente sans clé : restauration par la phrase de récupération (24 mots). Phrase jamais journalisée. */
  restoreFromPhrase?(phrase: string): Promise<RestorePhraseResult>;
  /** Phrase de récupération en attente de confirmation (lecture répétable), ou null. */
  getSetupMnemonic(): Promise<string | null>;
  getSetupMnemonicStatus(): Promise<"pending" | "confirmed" | "unavailable" | "unavailable-acknowledged" | "absent">;
  /** Copie la phrase en attente (lue par le processus principal) ; effacée à 60 s ou à la fermeture. */
  copySetupMnemonic(): Promise<{ copied: boolean }>;
  /** Profil ancien : prise d'acte que la phrase n'est plus affichable (jamais une confirmation). */
  acknowledgeRecoveryUnavailable(): Promise<void>;
  /** Une phrase vient d'être créée (premier démarrage des services) : l'état est à relire. */
  onRecoveryStatusChanged(callback: () => void): () => void;
  /** Seul appel qui efface la phrase : l'avocat a confirmé l'avoir notée. */
  ackSetupMnemonic(): Promise<void>;
  saveRecoveryPhrase(content: string): Promise<{ saved: boolean; path?: string }>;
  /** Acceptation horodatée de la charte pour ce texte (version + empreinte), ou `null`. */
  getCharterAcceptance(current: { version: string; textSha256: string }): Promise<CharterAcceptanceRecord | null>;
  /** Enregistre l'acceptation ; l'horodatage est posé par le processus principal. */
  acceptCharter(input: { name: string; version: string; textSha256: string }): Promise<CharterAcceptanceRecord>;
  /** Copie PDF de la charte acceptée (fenêtre cachée), seulement si le texte est celui accepté. */
  saveCharterCopy(input: { sections: ReadonlyArray<{ title: string; body: string }> }): Promise<{ saved: boolean; path?: string; reason?: "not_accepted" }>;
  /** « Annuler » de l'accueil : supprime l'acceptation, refusé une fois l'accueil terminé. */
  revokeCharter(): Promise<{ revoked: boolean; reason?: "none" | "onboarding_done" }>;
  /** Fin de l'accueil : l'acceptation n'est plus révocable depuis l'app. */
  finalizeCharter(): Promise<{ finalized: boolean }>;
  activateLicense(key: string): Promise<LicenseActivationResult>;
  getLicenseStatus(): Promise<LicenseActivationResult>;
  loginAndActivateLicense(email: string, password: string, totpCode?: string): Promise<LoginActivationResult>;
  getStorageHealth(path: string): Promise<StorageHealth | { ok: false; code: string }>;
  onLegalPackInstallProgress(callback: (progress: LegalPackInstallProgress) => void): () => void;
  ensureDefaultModel(): Promise<{ status: "installed"; model: string; displayName: string }>;
  installModel(modelId: string): Promise<{ status: "installed"; model: string; displayName: string }>;
  removeDefaultModel(): Promise<{ removed: true; model: string }>;
  removeModel(modelId: string): Promise<{ removed: true; model: string }>;
  /**
   * `directories` : chemins choisis qui sont des dossiers ; `missing` : chemins disparus depuis le choix (absents avec
   * un processus principal plus ancien).
   */
  pickCaseDocuments(): Promise<{ canceled: boolean; paths: string[]; directories?: string[]; missing?: string[]; importGrant?: string }>;
  onModelInstallProgress(callback: (progress: ModelInstallProgress) => void): () => void;
  onLegalPackUpdateAvailable(callback: (info: LegalPackUpdateAvailable) => void): () => void;
  onAppUpdateState(callback: (state: AppUpdateState) => void): () => void;
  checkAppUpdate(): Promise<void>;
  installAppUpdate(): Promise<void>;
  /** Historique des nouveautés de l'app (versions + notes), servi par le main. */
  getReleaseNotes(): Promise<{ releases: ReleaseNote[] }>;
  /** État du serveur juridique en ligne (sonde `GET /health`, sans jeton). */
  getLegalApiHealth(): Promise<LegalApiHealthResult>;
  /** Pack juridique local encore présent ? Suppression proposable ? (lecture seule) */
  getLocalLegalPackRemovalStatus(): Promise<LocalLegalPackRemovalStatus>;
  /** Supprime le pack juridique local. Aucun argument : le chemin est résolu et vérifié par le processus principal. */
  removeLocalLegalPack(): Promise<LocalLegalPackRemovalResult>;
  /** État de santé perf poussé périodiquement par le main. */
  onPerformanceState?(callback: (state: PerformanceStateDto) => void): () => void;
  /** Détail perf temps réel (RAM + apps gourmandes) — polled quand le panneau santé est ouvert. */
  getPerfDetail?(): Promise<PerfDetailDto>;
  /** Quitte une app tierce après confirmation native (perte de travail possible). */
  quitApp?(name: string): Promise<{ ok: boolean; cancelled?: boolean }>;
  onLibraryNewVersion(callback: (info: LibraryNewVersion) => void): () => void;
  onOpenLibraryChangelog(callback: (info: { version: string }) => void): () => void;
  getLibraryReleaseNotes(version: string): Promise<ReleaseNotes | null>;
  getNotifyPreference(): Promise<{ notifyOnLibraryUpdate: boolean }>;
  setNotifyPreference(enabled: boolean): Promise<{ notifyOnLibraryUpdate: boolean }>;
  dismissLibraryBanner(version: string): Promise<{ ok: true }>;
  downloadAuditLog(): Promise<{ saved: true; path: string } | { saved: false; reason: string }>;
  getUninstallPreview(): Promise<UninstallPreview>;
  confirmUninstall(input: {
    confirmationPhrase: string;
    targetIds: string[];
  }): Promise<{ started: true; logPath: string } | { started: false; reason: string }>;
  oauthMicrosoftConfigured(): Promise<boolean>;
  oauthMicrosoft(): Promise<OAuthTokens>;
  oauthGoogleConfigured(): Promise<boolean>;
  oauthGoogle(): Promise<OAuthTokens>;
  oauthCancel(): Promise<void>;
  getVaultStatus(): Promise<
    | { available: true; chunkCount: number; totalBytes: number; updatedAt: string | null }
    | { available: false; reason: string }
  >;
  vaultBackup(): Promise<{ ok: true; chunkCount: number } | { ok: false; reason: string }>;
  vaultRestore(): Promise<{ ok: true; backupKept: boolean } | { ok: false; reason: string }>;
  /** Émis par le main quand le verrou d'inactivité a coupé le backend. */
  onLocked(callback: () => void): () => void;
  /** Émis après revalidation périodique si le siège est révoqué ou pris ailleurs. */
  onLicenseInvalidated(callback: () => void): () => void;
  /** Relance les services locaux après verrouillage (Touch ID compris). */
  unlock(): Promise<{ ready: true } | { ready: false; canceled: true } | { ready: false; reason: "charter_required" } | { ready: false; reason: "restore_required" }>;
  /** Praxia Link (hôte cabinet / poste client) — cf. `docs/ops/praxia-link-setup.md`. */
  link: {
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

const bridge: PraxiaBridge = {
  getSystemInfo: () => ipcRenderer.invoke("praxia:system-info") as Promise<SystemInfo>,
  notifyNative: (payload) =>
    ipcRenderer.invoke("praxia:notify-native", payload) as Promise<{ ok: boolean }>,
  getModelInfo: () => ipcRenderer.invoke("praxia:model-info") as Promise<ModelInfo>,
  getPerfDetail: () => ipcRenderer.invoke("praxia:perf:detail") as Promise<PerfDetailDto>,
  quitApp: (name: string) =>
    ipcRenderer.invoke("praxia:perf:quit-app", name) as Promise<{ ok: boolean; cancelled?: boolean }>,
  getStorageInfo: () => ipcRenderer.invoke("praxia:storage-info") as Promise<StorageInfo>,
  getBridgeConfig: () => ipcRenderer.invoke("praxia:bridge-config") as Promise<BridgeConfig>,
  getAccountIdentity: () =>
    ipcRenderer.invoke("praxia:account-identity") as Promise<AccountIdentity | null>,
  getSecurityState: () => ipcRenderer.invoke("praxia:security-state") as Promise<SecurityState>,
  setAutoLockEnabled: (enabled) =>
    ipcRenderer.invoke("praxia:set-auto-lock-enabled", enabled) as Promise<{ autoLockEnabled: boolean }>,
  setIdleLock: (minutes) =>
    ipcRenderer.invoke("praxia:set-idle-lock", minutes) as Promise<{ idleLockMinutes: number }>,
  getContextLengthState: () =>
    ipcRenderer.invoke("praxia:context-length-state") as Promise<ContextLengthState>,
  setContextLength: (value) =>
    ipcRenderer.invoke("praxia:set-context-length", value) as Promise<{ contextLength: number; reverted: boolean }>,
  getPremiumLlmState: () =>
    ipcRenderer.invoke("praxia:premium-llm-state") as Promise<PremiumLlmState>,
  setPremiumLlmConsent: (consent) =>
    ipcRenderer.invoke("praxia:set-premium-llm-consent", consent) as Promise<PremiumLlmState>,
  onlineProviders: {
    list: () => ipcRenderer.invoke("praxia:online-providers:list") as Promise<OnlineProvidersState>,
    setKey: (input) => ipcRenderer.invoke("praxia:online-providers:set-key", input) as Promise<OnlineProviderKeyState>,
    clearKey: (input) => ipcRenderer.invoke("praxia:online-providers:clear-key", input) as Promise<OnlineProviderKeyState>,
    testKey: (input) => ipcRenderer.invoke("praxia:online-providers:test-key", input) as Promise<OnlineProviderKeyTestResult>,
    refreshModels: (input) => ipcRenderer.invoke("praxia:online-providers:refresh-models", input) as Promise<unknown>,
    verifyCustomModel: (input) =>
      ipcRenderer.invoke("praxia:online-providers:verify-custom-model", input) as Promise<unknown>,
    setAcks: (input) =>
      ipcRenderer.invoke("praxia:online-providers:set-acks", input) as Promise<{
        providerId: OnlineProviderId;
        acks: ProviderAckId[];
        staged: boolean;
      }>,
    select: (input) => ipcRenderer.invoke("praxia:online-providers:select", input) as Promise<unknown>,
    retry: () => ipcRenderer.invoke("praxia:online-providers:retry") as Promise<FlushResult>,
    openCreateKey: (input) =>
      ipcRenderer.invoke("praxia:online-providers:open-create-key", input) as Promise<{ opened: true } | { opened: false; reason: "canceled" | "refused" }>,
  },
  mcp: {
    getSettings: () => ipcRenderer.invoke("praxia:mcp-get-settings") as Promise<McpConnectorsState>,
    setSettings: (input) =>
      ipcRenderer.invoke("praxia:mcp-set-settings", input) as Promise<McpConnectorsState>,
    getExternalAccess: () =>
      ipcRenderer.invoke("praxia:mcp-get-external-access") as Promise<McpExternalAccessInfo>,
    setExternalSse: (input) =>
      ipcRenderer.invoke("praxia:mcp-set-external-sse", input) as Promise<
        { ok: true } | { ok: false; reason: string }
      >,
    generateExternalToken: () =>
      ipcRenderer.invoke("praxia:mcp-generate-external-token") as Promise<
        | { ok: true; token: string; cursorConfig: string }
        | { ok: false; reason: string }
      >,
    revokeExternalToken: () =>
      ipcRenderer.invoke("praxia:mcp-revoke-external-token") as Promise<{ ok: true }>,
  },
  openPortal: (path) =>
    ipcRenderer.invoke("praxia:open-portal", path) as Promise<OpenPortalResult>,
  startPremiumCheckout: () =>
    ipcRenderer.invoke("praxia:premium-checkout") as Promise<{ ok: boolean; reason?: string }>,
  getLegalKnowledgeStatus: () =>
    ipcRenderer.invoke("praxia:legal-knowledge-status") as Promise<LegalKnowledgeStatus>,
  setLegalJurisdiction: (jurisdictionId) =>
    ipcRenderer.invoke("praxia:set-legal-jurisdiction", jurisdictionId) as Promise<LegalKnowledgeStatus>,
  installLegalKnowledge: () =>
    ipcRenderer.invoke("praxia:install-legal-knowledge") as Promise<LegalKnowledgeInstallResult>,
  checkLegalKnowledgeUpdate: () =>
    ipcRenderer.invoke("praxia:check-legal-knowledge-update") as Promise<LegalPackUpdateCheck>,
  chooseStorage: (request) => ipcRenderer.invoke("praxia:choose-storage", request) as Promise<ChooseStorageResult>,
  getOnboardingState: () => ipcRenderer.invoke("praxia:onboarding-state") as Promise<OnboardingState>,
  startLocalServices: () =>
    ipcRenderer.invoke("praxia:start-local-services") as Promise<{ ready: true } | { ready: false; reason: "restore_required" }>,
  restoreFromPhrase: (phrase) => ipcRenderer.invoke("praxia:restore-from-phrase", phrase) as Promise<RestorePhraseResult>,
  getSetupMnemonic: () => ipcRenderer.invoke("praxia:get-setup-mnemonic") as Promise<string | null>,
  getSetupMnemonicStatus: () =>
    ipcRenderer.invoke("praxia:get-setup-mnemonic-status") as Promise<
      "pending" | "confirmed" | "unavailable" | "unavailable-acknowledged" | "absent"
    >,
  copySetupMnemonic: () => ipcRenderer.invoke("praxia:copy-setup-mnemonic") as Promise<{ copied: boolean }>,
  acknowledgeRecoveryUnavailable: () => ipcRenderer.invoke("praxia:ack-recovery-unavailable") as Promise<void>,
  onRecoveryStatusChanged: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on("praxia:recovery-status-changed", listener);
    return () => {
      ipcRenderer.removeListener("praxia:recovery-status-changed", listener);
    };
  },
  ackSetupMnemonic: () => ipcRenderer.invoke("praxia:ack-setup-mnemonic") as Promise<void>,
  saveRecoveryPhrase: (content: string) =>
    ipcRenderer.invoke("praxia:save-recovery-phrase", content) as Promise<{ saved: boolean; path?: string }>,
  getCharterAcceptance: (current) =>
    ipcRenderer.invoke("praxia:charter-status", current) as Promise<CharterAcceptanceRecord | null>,
  acceptCharter: (input) => ipcRenderer.invoke("praxia:charter-accept", input) as Promise<CharterAcceptanceRecord>,
  revokeCharter: () =>
    ipcRenderer.invoke("praxia:charter-revoke") as Promise<{ revoked: boolean; reason?: "none" | "onboarding_done" }>,
  finalizeCharter: () => ipcRenderer.invoke("praxia:charter-finalize") as Promise<{ finalized: boolean }>,
  saveCharterCopy: (input) =>
    ipcRenderer.invoke("praxia:save-charter-copy", input) as Promise<{ saved: boolean; path?: string; reason?: "not_accepted" }>,
  activateLicense: (key) =>
    ipcRenderer.invoke("praxia:activate-license", key) as Promise<LicenseActivationResult>,
  getLicenseStatus: () =>
    ipcRenderer.invoke("praxia:license-status") as Promise<LicenseActivationResult>,
  loginAndActivateLicense: (email, password, totpCode) =>
    ipcRenderer.invoke(
      "praxia:login-activate-license",
      email,
      password,
      totpCode,
    ) as Promise<LoginActivationResult>,
  getStorageHealth: (path) =>
    ipcRenderer.invoke("praxia:storage-health", path) as Promise<StorageHealth | { ok: false; code: string }>,
  onLegalPackInstallProgress: (callback) => {
    const listener = (_event: IpcRendererEvent, progress: LegalPackInstallProgress) => {
      callback(progress);
    };
    ipcRenderer.on("legal-pack:install-progress", listener);
    return () => ipcRenderer.removeListener("legal-pack:install-progress", listener);
  },
  ensureDefaultModel: () =>
    ipcRenderer.invoke("praxia:ensure-default-model") as Promise<{
      status: "installed";
      model: string;
      displayName: string;
    }>,
  installModel: (modelId) =>
    ipcRenderer.invoke("praxia:install-model", modelId) as Promise<{
      status: "installed";
      model: string;
      displayName: string;
    }>,
  removeDefaultModel: () =>
    ipcRenderer.invoke("praxia:remove-default-model") as Promise<{ removed: true; model: string }>,
  removeModel: (modelId) =>
    ipcRenderer.invoke("praxia:remove-model", modelId) as Promise<{ removed: true; model: string }>,
  pickCaseDocuments: () =>
    ipcRenderer.invoke("praxia:pick-case-documents") as Promise<{
      canceled: boolean;
      paths: string[];
      directories?: string[];
      missing?: string[];
      importGrant?: string;
    }>,
  onModelInstallProgress: (callback) => {
    const listener = (_event: IpcRendererEvent, progress: ModelInstallProgress) => {
      callback(progress);
    };
    ipcRenderer.on("praxia:model-install-progress", listener);
    return () => ipcRenderer.removeListener("praxia:model-install-progress", listener);
  },
  onLegalPackUpdateAvailable: (callback) => {
    const listener = (_event: IpcRendererEvent, info: LegalPackUpdateAvailable) => {
      callback(info);
    };
    ipcRenderer.on("legal-pack:update-available", listener);
    return () => ipcRenderer.removeListener("legal-pack:update-available", listener);
  },
  onAppUpdateState: (callback) => {
    const listener = (_event: IpcRendererEvent, state: AppUpdateState) => {
      callback(state);
    };
    ipcRenderer.on("app-update:state", listener);
    return () => ipcRenderer.removeListener("app-update:state", listener);
  },
  checkAppUpdate: () => ipcRenderer.invoke("praxia:check-app-update"),
  installAppUpdate: () => ipcRenderer.invoke("praxia:install-app-update"),
  getReleaseNotes: () =>
    ipcRenderer.invoke("praxia:get-release-notes") as Promise<{ releases: ReleaseNote[] }>,
  getLegalApiHealth: () => ipcRenderer.invoke("praxia:legal-api-health") as Promise<LegalApiHealthResult>,
  getLocalLegalPackRemovalStatus: () =>
    ipcRenderer.invoke("praxia:local-legal-pack-removal-status") as Promise<LocalLegalPackRemovalStatus>,
  removeLocalLegalPack: () => ipcRenderer.invoke("praxia:remove-local-legal-pack") as Promise<LocalLegalPackRemovalResult>,
  onPerformanceState: (callback) => {
    const listener = (_event: IpcRendererEvent, state: PerformanceStateDto) => {
      callback(state);
    };
    ipcRenderer.on("praxia:performance-state", listener);
    return () => ipcRenderer.removeListener("praxia:performance-state", listener);
  },
  onLibraryNewVersion: (callback) => {
    const listener = (_event: IpcRendererEvent, info: LibraryNewVersion) => {
      callback(info);
    };
    ipcRenderer.on("legal-pack:new-version", listener);
    return () => ipcRenderer.removeListener("legal-pack:new-version", listener);
  },
  onOpenLibraryChangelog: (callback) => {
    const listener = (_event: IpcRendererEvent, info: { version: string }) => {
      callback(info);
    };
    ipcRenderer.on("legal-pack:open-changelog", listener);
    return () => ipcRenderer.removeListener("legal-pack:open-changelog", listener);
  },
  getLibraryReleaseNotes: (version) =>
    ipcRenderer.invoke("praxia:legal-release-notes", version) as Promise<ReleaseNotes | null>,
  getNotifyPreference: () =>
    ipcRenderer.invoke("praxia:get-notify-preference") as Promise<{ notifyOnLibraryUpdate: boolean }>,
  setNotifyPreference: (enabled) =>
    ipcRenderer.invoke("praxia:set-notify-preference", enabled) as Promise<{
      notifyOnLibraryUpdate: boolean;
    }>,
  dismissLibraryBanner: (version) =>
    ipcRenderer.invoke("praxia:dismiss-library-banner", version) as Promise<{ ok: true }>,
  onLocked: (callback) => {
    const listener = () => {
      callback();
    };
    ipcRenderer.on("praxia:locked", listener);
    return () => ipcRenderer.removeListener("praxia:locked", listener);
  },
  onLicenseInvalidated: (callback) => {
    const listener = () => {
      callback();
    };
    ipcRenderer.on("praxia:license-invalidated", listener);
    return () => ipcRenderer.removeListener("praxia:license-invalidated", listener);
  },
  unlock: () => ipcRenderer.invoke("praxia:unlock") as Promise<{ ready: true } | { ready: false; canceled: true } | { ready: false; reason: "charter_required" } | { ready: false; reason: "restore_required" }>,
  downloadAuditLog: () =>
    ipcRenderer.invoke("praxia:download-audit") as Promise<
      { saved: true; path: string } | { saved: false; reason: string }
    >,
  getUninstallPreview: () => ipcRenderer.invoke("praxia:uninstall-preview") as Promise<UninstallPreview>,
  confirmUninstall: (input) =>
    ipcRenderer.invoke("praxia:confirm-uninstall", input) as Promise<
      { started: true; logPath: string } | { started: false; reason: string }
    >,
  oauthMicrosoftConfigured: () =>
    ipcRenderer.invoke("praxia:oauth-microsoft-configured") as Promise<boolean>,
  oauthMicrosoft: () => ipcRenderer.invoke("praxia:oauth-microsoft") as Promise<OAuthTokens>,
  oauthGoogleConfigured: () =>
    ipcRenderer.invoke("praxia:oauth-google-configured") as Promise<boolean>,
  oauthGoogle: () => ipcRenderer.invoke("praxia:oauth-google") as Promise<OAuthTokens>,
  oauthCancel: () => ipcRenderer.invoke("praxia:oauth-cancel") as Promise<void>,
  getVaultStatus: () =>
    ipcRenderer.invoke("praxia:vault-status") as Promise<
      | { available: true; chunkCount: number; totalBytes: number; updatedAt: string | null }
      | { available: false; reason: string }
    >,
  vaultBackup: () =>
    ipcRenderer.invoke("praxia:vault-backup") as Promise<
      { ok: true; chunkCount: number } | { ok: false; reason: string }
    >,
  vaultRestore: () =>
    ipcRenderer.invoke("praxia:vault-restore") as Promise<
      { ok: true; backupKept: boolean } | { ok: false; reason: string }
    >,
  link: {
    getInfo: () => ipcRenderer.invoke("praxia:link-get-info") as Promise<PraxiaLinkInfo>,
    hostEnable: (input) =>
      ipcRenderer.invoke("praxia:link-host-enable", input) as Promise<
        | { ok: true; inviteToken: string; inviteCode: string; info: PraxiaLinkInfo; warning?: string }
        | { ok: false; reason: string }
      >,
    hostDisable: () =>
      ipcRenderer.invoke("praxia:link-host-disable") as Promise<{ ok: true; info: PraxiaLinkInfo }>,
    pair: (input) =>
      ipcRenderer.invoke("praxia:link-pair", input) as Promise<
        { ok: true; info: PraxiaLinkInfo } | { ok: false; reason: string }
      >,
    disconnect: () =>
      ipcRenderer.invoke("praxia:link-disconnect") as Promise<{ ok: true; info: PraxiaLinkInfo }>,
    testConnection: () =>
      ipcRenderer.invoke("praxia:link-test-connection") as Promise<
        { ok: true } | { ok: false; reason: string }
      >,
    hostRegenerateInvite: () =>
      ipcRenderer.invoke("praxia:link-host-regenerate-invite") as Promise<
        | { ok: true; inviteToken: string; inviteCode: string; info: PraxiaLinkInfo }
        | { ok: false; reason: string }
      >,
    hostPatchChannels: (input) =>
      ipcRenderer.invoke("praxia:link-host-patch-channels", input) as Promise<
        { ok: true; info: PraxiaLinkInfo } | { ok: false; reason: string }
      >,
  },
};

contextBridge.exposeInMainWorld("praxia", bridge);
export type { SystemInfo, AuditExport, UninstallPreview, UninstallTarget };

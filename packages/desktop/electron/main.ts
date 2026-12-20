// Electron main process — Praxia POC desktop.
//
// Au lancement :
//   1. spawn le backend dev-server.js en sous-process (port 3001 mock)
//   2. attend que /health réponde
//   3. ouvre une BrowserWindow qui charge :
//      - en dev : http://localhost:5173 (Vite)
//      - en prod : app://praxia/index.html (scheme custom, plus file://)
//
// Quit handler propre : kill le backend avant que l'app s'arrête.
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { readFile as readFileAsync, writeFile as writeFileAsync } from "node:fs/promises";
import * as http from "node:http";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";

import {
  BrowserWindow,
  Notification,
  app,
  clipboard,
  crashReporter,
  dialog,
  ipcMain,
  protocol,
  session,
  systemPreferences,
} from "electron";
import { applyAppMenu } from "./app-menu";
import { createWindowOpenHandler, openExternalSafely, setOauthClientIds } from "./external-links";
import {
  devTrialBannerCss,
  devProfileRefusal,
  devProfileStorageRefusal,
  devProfileWindowTitle,
  resolveDevDataProfile,
  type DevProfileFeature,
  type DevTrialMode,
} from "./dev-data-profile";
import { initAppUpdater, checkForAppUpdate, installDownloadedAppUpdate } from "./app-updater";

import { IdleLock, isValidMnemonic } from "@praxia/auth";

import { ElectronAuthOsProvider, requireTouchId, unlessTouchIdCanceled } from "./auth/os-auth-electron";
import {
  acknowledgeUnavailableRecoveryPhrase,
  afterDatabaseOpened,
  confirmRecoveryPhrase,
  forgetUnverifiedRestore,
  hasExistingKey,
  isRestoreUnverified,
  readPendingRecoveryPhrase,
  recoveryPhraseStatus,
  resolveBootKey,
  restoreFromMnemonic,
  unlessRestoreRequired,
} from "./auth/db-key";
import { DbKeyRejectedError, restoreAndStart, startForOnboarding, type RestoreFlowDeps } from "./restore-flow";
import { registerRestorePhraseIpc } from "./restore-phrase-ipc";
import { createRecoveryClipboard, registerRecoveryPhraseIpc } from "./recovery-phrase-ipc";
import { createCharterFileStore, registerCharterIpc, writePrivateFileNoFollow } from "./charter-ipc";
import { flushFailureLogLine, registerOnlineProviderIpc } from "./online-provider-ipc";
import { createPendingClearStore, pendingClearPath } from "./online-provider-pending";
import {
  APP_INDEX_URL,
  registerAppProtocolHandler,
  registerAppSchemeAsPrivileged,
} from "./app-protocol";
import { rendererCsp } from "./csp";
import { startLocalCrashReporter } from "./crash-reporter";
import { classifyPickedPaths, normalizePickedDocumentPaths } from "./document-picker";
import { isDiskRefusal, legalPackInstallErrorMessage } from "./legal-pack-install-error";
import { microsoftOauthConfig, runMicrosoftOAuth } from "./email/microsoft-oauth";
import { googleOauthConfig, runGoogleOAuth } from "./email/google-oauth";
import { createSecureIpc, isTrustedRendererUrl, trustedPackagedRendererUrl } from "./ipc-guard";
import { guardIpcForProbe, windowOpenOpensExternally } from "./probe-ipc";
import { decideAutoUpdate, packUpdateCheckApplies, shouldCheckNow, summarizeUpdateCheck, type LegalPackUpdateCheck } from "./legal-pack-auto-update";
import { createLegalPackManager } from "./legal-pack-manager";
import { migrateLegalPackEncryption } from "./legal-pack-migrate";
import { ensureLegalLibraryStatsSidecar } from "@praxia/legal-knowledge";
import {
  activateLicense,
  clearLicenseCache,
  getDeviceId,
  readAccountIdentity,
  readLicenseKey,
  readLicenseState,
  refreshLicenseValidatedAt,
} from "./license";
import { scheduleLicenseRevalidate } from "./license-revalidate-schedule";
import { lockSafeStorageForProbe } from "./safe-storage-guard";
import {
  PROBE_FLAG_TOKEN,
  PROBE_READY_FILE,
  probeReadyText,
  readStorageJsonFile,
  resolveProbeMode,
  systemTempRoots,
} from "./probe-mode";
import {
  BootServiceError,
  backendHealthTimeoutMs,
  isRetriableBootError,
  runBootWithRetry,
  startupRetryDialogOptions,
} from "./boot-retry";
import { loginAndFetchLicense } from "./account-login";
import { checkStorageHealthPath, getStorageHealth, isSameVolume } from "./storage-health";
import { createVaultHttpClient, backupBytes, restoreBytes } from "./vault-backup";
import { snapshotEncryptedDb } from "./vault-snapshot";
import { safeReplaceDb } from "./vault-restore-swap";
import { openEncryptedDb } from "@praxia/storage";
import {
  DEFAULT_IDLE_LOCK_MINUTES,
  clampIdleLockMinutes,
  loadSecuritySettings,
  saveIdleLockMinutes,
  saveAutoLockEnabled,
} from "./security-settings";
import {
  curatedConnectors,
  loadMcpSettings,
  resolveEnabledServers,
  saveMcpSettings,
} from "./mcp-settings";
import { accessFilePath, registerMcpExternalAccessIpc } from "./mcp-external-info";
import { registerPraxiaLinkIpc } from "./praxia-link-info";
import {
  isClientMode as isPraxiaLinkClientMode,
  isHostMode as isPraxiaLinkHostMode,
  linkHostStatePath,
  loadLinkConfig,
  persistHostLanPin,
  resolveLinkConnectOrigins,
  shouldPinHostCertificate,
  startClientSession,
  startHostGateways,
  stopHostGateways,
  verifyLanCertificatePin,
} from "./praxia-link/runtime";
import { PREMIUM_LLM_SETTINGS_FILENAME, loadPremiumLlmSettings, saveCloudLlmConsent } from "./premium-llm-settings";
import { createPremiumLlmProxy } from "./premium-llm-proxy";
import { PortalProxyLlmClient } from "./portal-llm-client";
import { resolvePremiumRequireGliner } from "./premium-gliner-policy";
import { registerGlinerDetector } from "./gliner-bootstrap";
import {
  listTopApps,
  quitAppByName,
  isSafeAppName,
  extractAppName,
  readMemoryPressureLevel,
} from "./process-monitor";
import { resolveLegalPackRepositoryConfig } from "./legal-pack-repository-config";
import {
  PORTAL_DEFAULT_URL,
  destinationEnv,
  oauthClientId,
  resolvePortalUrl as resolvePortalUrlFromEnv,
  resolvePremiumLlmUrl,
} from "./network-destinations";
import { readSelectedChatModel, saveSelectedChatModel } from "./chat-model-settings";
import {
  BACKEND_DOWN_DIALOG,
  BACKEND_RESTART_FAILED_DIALOG,
  afterIpcDrained,
  decideBackendExit,
  runBackendDownPrompt,
} from "./backend-supervisor";
import { ensureChatModelAtBoot, fetchEffectiveChatMode } from "./chat-model-boot";
import {
  isJurisdictionId,
  loadLegalSettings,
  saveDismissedBannerVersion,
  saveLegalJurisdiction,
  saveLegalNotifiedVersion,
  saveLegalUpdateCheck,
  saveNotifyPreference,
  type PraxiaLegalSettings,
} from "./legal-settings";
import {
  parseReleaseNotes,
  releaseNotesUrl,
  shouldNotifyNewVersion,
  type ReleaseNotes,
} from "./legal-release-notes";
import { fetchLegalApiHealth, legalApiHealthUrl } from "./legal-api-health";
import { planLocalPackRemoval, removalOffer, removeLocalPack, type RemovalOfferReason } from "./local-legal-pack-removal";
import { BACKEND_STDIO, attachLegalApiTokenBridge, requestLegalApiToken } from "./legal-api-token";
import { systemPath } from "./backend-env";
import { buildBackendSpawnEnv } from "./backend-spawn-env";
import { attachBackendSecretsBridge, backendSecretsEnv } from "./backend-secrets";
import {
  MIGRATION_NOTICE_HTML,
  MigrationConsentDeclinedError,
  assertBackendAsksMigrationConsent,
  createMigrationStatus,
  healthDeadlineMs,
  migrationConsentDialog,
  migrationConsentValue,
  wireMigrationStatus,
} from "./migration-status";
import { EMBEDDED_AI_WARNING_CONTINUE, embeddedAiSupport, embeddedAiWarningDialog } from "./embedded-ai-requirement";
import { OllamaManager, reapOrphanedEmbeddedOllama } from "./ollama-manager";
import {
  assessHealth,
  pickContextLength,
  maxSafeContextLength,
  clampContextLength,
  CONTEXT_FLOOR,
  CONTEXT_ABSOLUTE_MAX,
  type MemorySnapshot,
} from "./performance-advisor";
import {
  readContextLengthOverride,
  saveContextLengthOverride,
  clearContextLengthOverride,
} from "./context-length-settings";
import {
  DEFAULT_PRAXIA_MODEL,
  findInstallableModel,
  requiredFreeBytesForModel,
  selectRecommendedPraxiaModel,
  type PraxiaModelSpec,
} from "./ollama-model-catalog";
import {
  InsufficientDiskSpaceError,
  OllamaModelInstaller,
  type OllamaPullProgress,
} from "./ollama-model-installer";
import { OllamaBinaryMissingError, resolveOllamaBinary } from "./ollama-installer";
import {
  type PraxiaStorageConfig,
  loadStorageConfig,
  prepareStorageLayout,
  saveStorageConfig,
} from "./storage-config";
import { validateStorageLocation, type StorageRefusalCode } from "./storage-policy";
import { createStorageUsageCache } from "./storage-usage";
import {
  buildStorageInfo,
  embedModelRequiredFreeBytes,
  PRAXIA_EMBED_MODEL,
} from "./storage-info";
import { computeStorageRequirement, requiredBytesOnDataVolume } from "./storage-requirement";
import {
  chatModelChoiceFromRequest,
  parseStorageChoiceRequest,
  trialModeRefusal,
  type StorageChoiceRequest,
} from "./storage-choice";
import { buildOnboardingState, isCharterFinalized, isDatabaseInitialized } from "./onboarding-state";
import { createCharterStartGate, unlessCharterRequired } from "./charter-start-gate";
import { createSingleFlight } from "./single-flight";
import { resolveBackendPort } from "./backend-port";
import { probeOwnBackend } from "./backend-health";
import { createKeyedMutex } from "./keyed-mutex";
import { buildUninstallPreview, createUninstallScript, type UninstallPreview, type UninstallTarget } from "./uninstall-plan";

const isDev = !app.isPackaged;
// Port du backend local : 3001 de préférence (URL MCP externe stable), sinon un
// port libre choisi par l'OS — un serveur de dev déjà sur 3001 ne doit plus
// arrêter le moteur. Résolu UNE fois au `whenReady`, avant la 1re fenêtre, pour
// que la CSP (`connect-src`) et la config du renderer portent le port réel.
const PREFERRED_BACKEND_PORT = 3001;
let backendPort = PREFERRED_BACKEND_PORT;
let backendPortError: string | null = null;
const DEFAULT_OLLAMA_PORT = 11434;
const EMBEDDED_OLLAMA_FALLBACK_PORTS = [11435, 11436, 11437] as const;
const PACKAGED_RENDERER_BUNDLE_ROOT = path.join(__dirname, "..", "dist");
// Privileged custom scheme MUST be registered before `app.ready`.
registerAppSchemeAsPrivileged(protocol);
// App empaquetée : PATH FIXE du système pour le principal lui-même, avant tout lancement. Les outils appelés par
// simple nom (ps, sysctl, osascript, fdesetup, tailscale) ne peuvent plus être choisis par un PATH posé hors de l'app
// (`launchctl setenv`). C'est déjà le PATH de launchd pour une app ouverte depuis le Finder. Cf. backend-env.ts.
if (app.isPackaged) process.env.PATH = systemPath(process.platform, process.env);
// Dossier de données d'essai (PRAXIA_DEV_USER_DATA_DIR) : AVANT Crashpad et tout `getPath("userData")`, pour
// qu'un essai de l'app sur une COPIE des données ne lise ni n'écrive jamais la vraie base. Refusé (arrêt avec
// message) dans un build de production. Cf. electron/dev-data-profile.ts.
// Même licence et même identifiant d'appareil que l'app réelle : en profil d'essai, Praxia Link (hôte et poste
// client), la sauvegarde au coffre en ligne et la désinstallation sont refusés explicitement (cf. devProfileRefusal).
// La restauration depuis le coffre reste permise : lecture seule côté portail, écriture dans la copie.
// Mode d'essai : copie des données, ou code non publié sur la VRAIE base (PRAXIA_DEV_USE_REAL_DATA=1). Les deux
// coupent la mise à jour, Praxia Link et le coffre, et s'affichent en permanence (bandeau + titre).
let devTrialMode: DevTrialMode | null = null;
// Dossier d'essai actif (null hors essai) : « Choisir le stockage » ne peut viser que ce dossier ou ses enfants.
let devDataProfileDir: string | null = null;
// Profil d'essai : jamais de mise à jour automatique (elle remplacerait l'app d'essai par la version publiée).
let appUpdatesDisabled = false;
function refuseInDevProfile(feature: DevProfileFeature): void {
  const refusal = devProfileRefusal(devTrialMode !== null, feature, devTrialMode ?? "profile");
  if (refusal !== null) throw new Error(refusal);
}
// Mode sonde (--praxia-probe-user-data, cf. electron/probe-mode.ts) : la sonde de sortie lance l'app SIGNÉE sur un
// dossier jetable. Lu AVANT tout `getPath`, le verrou d'instance et Crashpad ; accepté aussi en production, mais
// seulement pour un dossier vide sous un dossier temporaire fixé par le système (jamais TMPDIR), hors du vrai profil et
// de son dataRoot (home lu par getpwuid, jamais HOME). En mode sonde : Trousseau factice, aucun `storage.json` utilisé,
// aucun service (clé de la base, Touch ID, moteur, Ollama), ni mise à jour, ni licence, ni compte, ni Link.
let probeDir: string | null = null;
let probeNonce = "";
function refuseInProbe(what: string): void {
  if (probeDir !== null) throw new Error(`Mode sonde : ${what} refusé (dossier jetable, aucun service démarré).`);
}
{
  const probeInput = {
    argv: process.argv,
    env: process.env,
    systemTmpRoots: systemTempRoots,
    homedir: () => {
      try {
        return os.userInfo().homedir;
      } catch {
        return "";
      }
    },
    readStorageJson: readStorageJsonFile,
    uid: () => process.getuid?.() ?? -1, // sans uid connu : aucun dossier ne correspond, refus fermé
  };
  const probe = resolveProbeMode(probeInput);
  const stopProbe = (reason: string): never => {
    process.stderr.write(`[probe] refusé : ${reason}\n`);
    app.exit(1);
    // app.exit ne stoppe pas l'évaluation du module : rien d'autre ne doit démarrer (Crashpad, whenReady).
    process.exit(1);
  };
  if (probe.kind === "refused") {
    stopProbe(probe.reason);
  } else if (probe.kind === "probe") {
    probeDir = probe.dir;
    probeNonce = probe.nonce;
    // Garde centrale de safeStorage (safe-storage-guard.ts) verrouillée AVANT tout : licence, clé de la base et coffre
    // rendent « indisponible / aucune licence » sans jamais appeler safeStorage, donc sans lire le vrai Trousseau.
    lockSafeStorageForProbe();
    // Trousseau factice de Chromium, pour ce qui ne passe pas par safeStorage (chiffrement des cookies). Le poser ne
    // prouve pas qu'il est honoré : la preuve se fait sur un compte macOS de test (docs/TO-TEST-ON-REBUILD.md).
    app.commandLine.appendSwitch("use-mock-keychain");
    // Course : le dossier a pu changer depuis le contrôle (rempli, remplacé par un lien) ; revérifié juste avant.
    const again = resolveProbeMode(probeInput);
    if (again.kind !== "probe" || again.dir !== probe.dir) {
      stopProbe(again.kind === "refused" ? again.reason : "dossier de sonde modifié entre deux contrôles");
    }
    app.setPath("userData", probe.dir);
    app.setPath("sessionData", probe.dir);
    app.setPath("crashDumps", path.join(probe.dir, "Crashpad"));
    devTrialMode = "probe";
    appUpdatesDisabled = true;
    process.stderr.write(`[probe] ${PROBE_FLAG_TOKEN} : dossier jetable ${probe.dir}\n`);
  }
}
if (probeDir === null) {
  let packagedDevProfileAllowed = false;
  try {
    packagedDevProfileAllowed =
      (JSON.parse(readFileSync(path.join(app.getAppPath(), "package.json"), "utf8")) as { praxiaDevProfile?: unknown })
        .praxiaDevProfile === true;
  } catch {
    packagedDevProfileAllowed = false;
  }
  const devProfile = resolveDevDataProfile({
    env: process.env,
    defaultUserData: app.getPath("userData"),
    isPackaged: app.isPackaged,
    packagedDevProfileAllowed,
  });
  if (devProfile.kind === "refused") {
    dialog.showErrorBox("Praxia — dossier de données d'essai refusé", devProfile.reason);
    app.exit(1);
    // app.exit ne stoppe pas l'évaluation du module : rien d'autre ne doit démarrer (Crashpad, whenReady).
    process.exit(1);
  } else if (devProfile.kind === "profile") {
    devDataProfileDir = devProfile.dir;
    app.setPath("userData", devProfile.dir);
    app.setPath("sessionData", devProfile.dir);
    app.setPath("crashDumps", path.join(devProfile.dir, "Crashpad"));
    devTrialMode = "profile";
    process.stderr.write(`[dev-data-profile] données d'essai : ${devProfile.dir}\n`);
  } else if (devProfile.kind === "real-trial") {
    devTrialMode = "real-trial";
    process.stderr.write("[dev-data-profile] build d'essai sur la VRAIE base (PRAXIA_DEV_USE_REAL_DATA=1)\n");
  }
  appUpdatesDisabled = devTrialMode !== null;
}

// Une seule instance par dossier de données : le verrou d'Electron vit dans `userData`, fixé juste au-dessus (copie
// d'essai ou vrai dossier). Deux instances sur le même dossier ouvriraient la même base SQLCipher en écriture ; deux
// instances sur deux dossiers différents (vraie app + copie d'essai) restent possibles.
if (!app.requestSingleInstanceLock()) {
  process.stderr.write("[single-instance] Praxia est déjà ouverte sur ce dossier de données : arrêt de cette instance\n");
  app.exit(0);
  process.exit(0);
}
app.on("second-instance", () => {
  if (mainWindow === null || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

// Crashpad armé avant app.whenReady() : minidumps écrits LOCALEMENT sous
// app.getPath("crashDumps") pour diagnostiquer un crash chez un client, et
// JAMAIS uploadés (les dumps capturent la mémoire du process — données cabinet
// potentielles dedans ; submitURL est requis par l'API même sans upload).
crashReporter.start({
  uploadToServer: false,
  submitURL: "https://crash.invalid/praxia",
  compress: true,
});

// GPU / utility process mort : trace lisible dans les logs (le renderer a son
// propre handler render-process-gone avec reload).
app.on("child-process-gone", (_event, details) => {
  process.stderr.write(`[child-process] gone: ${details.type} ${details.reason} (exit ${String(details.exitCode ?? "?")})\n`);
});

const trustedRendererUrl = isDev ? undefined : trustedPackagedRendererUrl();
// Enregistrement IPC : origine vérifiée via createSecureIpc (garde non-oubliable).
// Démarrage des services locaux : refusé tant que la charte n'est pas finalisée, sauf pour l'accueil (drapeau en
// mémoire, cf. charter-start-gate.ts). La charte est relue sur disque à chaque appel, par le principal.
const charterStartGate = createCharterStartGate({
  isFinalized: async () => isCharterFinalized(await createCharterFileStore(app.getPath("userData")).readFile()),
});

// Ne pas enregistrer de handler via ipcMain directement.
const secureIpc = guardIpcForProbe(createSecureIpc(ipcMain, isDev, trustedRendererUrl), probeDir !== null);
const praxiaBridgeToken = randomBytes(32).toString("base64url");
// Backend prêt (coffre ouvert) : les canaux des fournisseurs en ligne peuvent l'appeler.
let onlineProviderBackendServing = false;
const praxiaImportGrantToken = randomBytes(32).toString("base64url");
const praxiaInternalToken = randomBytes(32).toString("base64url");
let backendProcess: ChildProcess | null = null;
// Redémarrages auto consécutifs du backend après une mort inattendue (backoff
// exponentiel 1 s → 16 s, cf. backend-supervisor). Remis à zéro après 60 s sains.
let backendCrashRestarts = 0;
// Relance auto après crash en attente : annulée par stopBackend, sinon elle
// lancerait un backend orphelin pendant une nouvelle tentative de démarrage.
let backendCrashRestartTimer: ReturnType<typeof setTimeout> | null = null;
let premiumLlmProxy: { stop(): Promise<void> } | null = null;
let mainWindow: BrowserWindow | null = null;
let ollamaManager: OllamaManager | null = null;
/**
 * Démarrage d'Ollama « en vol » (sérialisation anti-course). Deux unlock
 * concurrents (double-clic, IPC ré-entrant) sonderaient sinon le même port libre
 * AVANT que l'un ait bind son `ollama serve` → deux process sur des ports
 * différents = fuite. Tant que non-null, les appels suivants attendent le même
 * résultat au lieu d'en spawn un second.
 */
let ollamaStartInFlight: Promise<void> | null = null;
let quitCleanupStarted = false;
let praxiaStorage: PraxiaStorageConfig | null = null;
let praxiaLegalSettings: PraxiaLegalSettings | null = null;
/** Dernier check de mise à jour du pack juridique (ms epoch). null = jamais. */
let lastLegalCheckMs: number | null = null;
const LEGAL_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6h
/** Timer du check périodique du pack juridique, à nettoyer au quit. */
let legalCheckIntervalRef: ReturnType<typeof setInterval> | null = null;
// Clé SQLCipher (hex 64c) gardée en mémoire uniquement, jamais loggée ni
// persistée en clair. Vidée au verrouillage auto (IdleLock) puis re-dérivée.
let praxiaDbKeyHex: string | null = null;
/**
 * Sel (non secret) qui a servi à dériver `praxiaDbKeyHex`, et le dossier de données de cette dérivation. Seul ce sel
 * est recopié après la preuve (`afterDatabaseOpened`), et seulement vers ce dossier. Vidé avec la clé.
 */
let praxiaDbSalt: { readonly salt: Buffer; readonly dataRoot: string | null } | null = null;
/** Sel de la clé en mémoire, s'il a été dérivé pour ce dossier de données ; sinon null (rien ne sera copié). */
function praxiaDbSaltFor(dataRoot: string | null): Buffer | null {
  return praxiaDbSalt !== null && praxiaDbSalt.dataRoot === dataRoot ? praxiaDbSalt.salt : null;
}
/** Session Praxia Link en mode client : verrouillée tant que Touch ID + ping hôte n'ont pas réussi. */
let praxiaLinkClientLocked = true;
let idleLock: IdleLock | null = null;
let ollamaBaseUrl = `http://127.0.0.1:${DEFAULT_OLLAMA_PORT}`;
// Modèle d'EMBEDDING requis par le backend : PRAXIA_EMBED_MODEL (./storage-info, SSOT).
// Contexte Ollama effectif au dernier spawn (table RAM, cf. performance-advisor).
let currentContextLength = 8192;
/** Timer d'émission de l'état de santé perf vers le renderer, à nettoyer au quit. */
let perfTimerRef: ReturnType<typeof setInterval> | null = null;
/** Revalidation licence (boot + 6 h) — dispose dans `before-quit`. */
let licenseRevalidateDispose: (() => void) | null = null;
const selectedPraxiaModel = selectRecommendedPraxiaModel(os.totalmem());

const defaultModelInstall = createSingleFlight(ensureDefaultModelInstalled);
/** Mutex global d'installation du pack juridique, par juridiction.
 * Garantit qu'au plus une install (Cœur ou paliers) tourne à la fois pour
 * une jurisdictionId donnée, même si deux chemins concurrents (IPC user +
 * reprise au boot) se déclenchent simultanément. */
const legalInstallMutex = createKeyedMutex();

// Espace demandé pour un choix de modèle : calcul unique partagé avec l'accueil (storage-requirement).
function storageRequirementFor(request: StorageChoiceRequest | null) {
  return computeStorageRequirement({
    chatModel: chatModelChoiceFromRequest(
      request,
      (id) => findInstallableModel(id)?.sizeBytes ?? null,
      selectedPraxiaModel.sizeBytes,
    ),
    library: "local",
  });
}

function estimatedInitialStorageBytes(): number {
  return storageRequirementFor(null).totalBytes;
}

async function ensureModelInstalled(model: PraxiaModelSpec) {
  const installer = new OllamaModelInstaller({ baseUrl: ollamaBaseUrl });
  const sendProgress = (progress: OllamaPullProgress): void => {
    mainWindow?.webContents.send("praxia:model-install-progress", {
      model: model.id,
      ...progress,
    });
  };

  sendProgress({ status: `Vérification du modèle local (${model.name})` });
  let result;
  try {
    const installOptions: {
      onProgress: (progress: OllamaPullProgress) => void;
      modelsDir?: string;
      requiredFreeBytes: number;
    } = {
      onProgress: sendProgress,
      requiredFreeBytes: requiredFreeBytesForModel(model),
    };
    if (praxiaStorage !== null) installOptions.modelsDir = praxiaStorage.ollamaModelsDir;
    result = await installer.ensureInstalled(model.id, installOptions);
  } catch (err) {
    if (err instanceof InsufficientDiskSpaceError) {
      process.stderr.write(`[ollama] ${err.message}\n`);
      sendProgress({ status: err.message });
    }
    throw err;
  }
  sendProgress({ status: "Modèle installé", percent: 100 });
  // Le modèle installé DEVIENT le modèle de chat : persisté pour les prochains
  // boots, et le backend (qui lit le modèle via env au spawn) est relancé pour
  // le prendre en compte — sinon l'assistant resterait sur l'ancien défaut
  // (« model not found » constaté en réel après l'onboarding).
  try {
    const userData = app.getPath("userData");
    const previous = readSelectedChatModel(userData);
    saveSelectedChatModel(userData, model.id);
    if (previous !== model.id && backendProcess !== null) {
      stopBackend();
      const started = await startBackend();
      if (started) await waitForBackend();
    }
  } catch (err) {
    process.stderr.write(`[model] persist/restart après install: ${err instanceof Error ? err.message : String(err)}\n`);
  }
  return {
    ...result,
    displayName: model.name,
  };
}

async function ensureDefaultModelInstalled() {
  return ensureModelInstalled(selectedPraxiaModel);
}

// Une seule installation en vol par modèle (clic « Suivant » répété, retour
// en arrière dans le wizard…) : on réutilise la promesse en cours.
const modelInstallsInFlight = new Map<string, Promise<Awaited<ReturnType<typeof ensureModelInstalled>>>>();

function installPraxiaModelOnce(model: PraxiaModelSpec) {
  const inFlight = modelInstallsInFlight.get(model.id);
  if (inFlight) return inFlight;
  const run = ensureModelInstalled(model).finally(() => {
    modelInstallsInFlight.delete(model.id);
  });
  modelInstallsInFlight.set(model.id, run);
  return run;
}

function resolveBackendEntry(): string | null {
  // Bundle esbuild auto-suffisant produit par `pnpm bundle:backend`.
  const bundled = path.resolve(__dirname, "backend-bundle.cjs");
  if (existsSync(bundled)) return bundled;
  return null;
}

/**
 * Relances auto épuisées : on prévient l'utilisateur au lieu de laisser l'UI
 * afficher « indisponible » partout sans explication (garde-fous dans
 * runBackendDownPrompt : quit, verrou, boîtes empilées).
 */
async function promptBackendDown(): Promise<void> {
  const show = async (options: Electron.MessageBoxOptions) => {
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
    return (win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)).response;
  };
  const result = await runBackendDownPrompt({
    isQuitting: () => quitCleanupStarted,
    hasDbKey: () => praxiaDbKeyHex !== null,
    isBackendRunning: () => backendProcess !== null,
    showDialog: () => show(BACKEND_DOWN_DIALOG),
    start: () => startBackend(),
    waitHealthy: () => waitForBackend(),
    resetRestarts: () => {
      backendCrashRestarts = 0;
    },
  });
  process.stdout.write(`[backend] boîte moteur arrêté : ${result}\n`);
  if (result === "failed" && !quitCleanupStarted && praxiaDbKeyHex !== null) await show(BACKEND_RESTART_FAILED_DIALOG);
}

// Migration de base signalée par le backend (canal IPC) : l'attente de /health est prolongée tant qu'elle dure,
// et son message d'échec est montré à l'avocat (cf. startLocalServices).
const backendMigration = createMigrationStatus();
// Build d'essai sur la vraie base : accord donné par l'avocat pour un passage de version (« <de>:<vers> »), transmis
// au serveur au relancement. Jamais persisté : chaque lancement redemande.
let approvedMigrationConsent: string | null = null;

// Fenêtre « Sauvegarde de vos données avant mise à jour — ne quittez pas » pendant la migration. Fenêtre à part,
// au-dessus de l'app : la fenêtre principale peut déjà afficher l'app (déverrouillage), on n'y touche pas.
let migrationNotice: BrowserWindow | null = null;
function showMigrationNotice(): void {
  if (migrationNotice !== null && !migrationNotice.isDestroyed()) return;
  const parent = mainWindow !== null && !mainWindow.isDestroyed() ? mainWindow : undefined;
  const notice = new BrowserWindow({
    ...(parent ? { parent } : {}),
    width: 460,
    height: 120,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    show: false,
    backgroundColor: "#f7f5ef",
    title: devProfileWindowTitle(devTrialMode !== null, "Praxia", devTrialMode ?? "profile"),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: false, devTools: false },
  });
  migrationNotice = notice;
  // Build d'essai : même pastille que la fenêtre principale (la page de la fenêtre n'a aucun script, la feuille
  // est injectée par le processus principal).
  if (devTrialMode !== null) {
    const mode = devTrialMode;
    notice.webContents.on("did-finish-load", () => {
      void notice.webContents.insertCSS(devTrialBannerCss(mode), { cssOrigin: "user" }).catch(() => undefined);
    });
  }
  notice.once("ready-to-show", () => notice.show());
  notice.on("closed", () => {
    if (migrationNotice === notice) migrationNotice = null;
  });
  void notice.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(MIGRATION_NOTICE_HTML));
}
function closeMigrationNotice(): void {
  if (migrationNotice !== null && !migrationNotice.isDestroyed()) migrationNotice.destroy();
  migrationNotice = null;
}

async function waitForBackend(timeoutMs = 15_000): Promise<boolean> {
  const start = Date.now();
  for (;;) {
    if (backendMigration.failure() !== null) return false;
    if (backendMigration.consentRequest() !== null) return false;
    if (backendMigration.keyRejected()) return false;
    const probe = await probeOwnBackend({ port: backendPort, token: praxiaBridgeToken });
    if (probe === "ours") return true;
    if (probe === "foreign") {
      // Un AUTRE serveur répond sur notre port (mauvais jeton / autre appli) :
      // inutile d'attendre, ce n'est pas notre moteur.
      process.stderr.write(`[backend] le port ${backendPort} répond mais ce n'est pas le moteur Praxia de cette session.\n`);
      return false;
    }
    const deadline = healthDeadlineMs({
      start,
      timeoutMs,
      migrationStartedAt: backendMigration.startedAt(),
      migrationFinishedAt: backendMigration.finishedAt(),
    });
    if (Date.now() > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

/**
 * Si l'utilisateur est PREMIUM et qu'un portail est configuré, démarre le proxy
 * LLM premium local (compatible Ollama) qui route le chat vers le cloud souverain
 * (pseudonymisé) tout en laissant les embeddings passer vers l'Ollama local réel.
 *
 * Fail-safe absolu : tier non-premium, clé absente ou la MOINDRE erreur →
 * retourne `null` et le backend retombe sur l'Ollama local réel exactement comme
 * aujourd'hui. La clé de licence n'entre JAMAIS dans l'environnement de LANCEMENT du backend ni dans les logs.
 */
async function maybeStartPremiumLlmProxy(
  realOllamaUrl: string,
  dir: string,
): Promise<{ baseUrl: string; chatModel?: string } | null> {
  const tier = readLicenseState({ dir, now: Date.now() }).tier;
  if (tier !== "premium") return null;

  // App construite : le portail du build, jamais une adresse héritée (la clé de licence y part).
  const portalUrl = resolvePremiumLlmUrl(endpointEnv());
  const licenseKey = readLicenseKey({ dir });
  if (!licenseKey) return null;

  try {
    const client = new PortalProxyLlmClient({
      portalUrl,
      licenseKey,
      localEmbed: async () => {
        throw new Error("embeddings handled locally by the proxy pass-through");
      },
      // Masquage fermé : app empaquetée ⇒ GLiNER exigé, PRAXIA_PREMIUM_REQUIRE_GLINER hérité ignoré.
      requireGliner: resolvePremiumRequireGliner({
        isPackaged: app.isPackaged,
        env: process.env,
        warn: (m) => process.stderr.write(m),
      }),
    });
    const proxy = createPremiumLlmProxy({
      client,
      localOllamaUrl: realOllamaUrl,
      consentEnabled: () => loadPremiumLlmSettings(dir).cloudLlmConsent,
    });
    const { port } = await proxy.start();
    premiumLlmProxy = proxy;
    return {
      baseUrl: `http://127.0.0.1:${port}`,
      chatModel: process.env.PRAXIA_PREMIUM_LLM_MODEL ?? "gemma4-cloud",
    };
  } catch {
    // Fail-safe : on retombe silencieusement sur l'Ollama local. Aucune valeur
    // sensible (clé, contenu) ne doit fuiter dans ce log.
    process.stderr.write("[premium-llm] proxy indisponible, repli sur l'Ollama local.\n");
    return null;
  }
}

/**
 * `expectedDataRoot` : dossier pour lequel la clé en mémoire a été décidée (startLocalServices). La base lancée est CE
 * dossier ; s'il n'est plus le dossier configuré au moment du lancement, rien ne part.
 */
async function startBackend(expectedDataRoot?: string): Promise<boolean> {
  const entry = resolveBackendEntry();
  if (entry === null) {
    return false;
  }
  // Fail-secure : sans clé de chiffrement en mémoire, on ne lance pas le backend.
  if (praxiaDbKeyHex === null) {
    return false;
  }
  if (backendPortError !== null) throw new BootServiceError(backendPortError);
  // Build d'essai sur la vraie base : `electron .` ne reconstruit pas le bundle ; un serveur d'avant la demande
  // d'accord migrerait la vraie base sans accord. Refus avant tout lancement.
  if (devTrialMode === "real-trial") {
    assertBackendAsksMigrationConsent(readFileSync(entry, "utf8"));
  }

  // PREMIUM : route le chat LLM via le proxy souverain si possible (fail-safe local).
  // Les embeddings traversent le proxy jusqu'à l'Ollama local réel (realOllamaUrl).
  const realOllamaUrl = ollamaBaseUrl;
  const premium = await maybeStartPremiumLlmProxy(realOllamaUrl, app.getPath("userData"));
  const llmBaseUrl = premium?.baseUrl ?? realOllamaUrl;

  // ELECTRON_RUN_AS_NODE=1 fait tourner le binaire Electron comme un Node pur,
  // ce qui évite de dépendre du Node système (utile une fois packagé).
  const selectedLegalJurisdiction = currentLegalSettings().selectedJurisdictionId ?? undefined;
  const legalPackPublicKey = legalPackRepositoryConfig()?.signaturePublicKey;
  // Dossier changé pendant les attentes (Touch ID, proxy premium) : la clé ne vaut pas pour le nouveau dossier.
  if (expectedDataRoot !== undefined && praxiaStorage?.dataRoot !== expectedDataRoot) return false;
  const dataDir = expectedDataRoot ?? praxiaStorage?.dataRoot;
  const child = spawn(process.execPath, [entry], {
    // App construite : liste blanche des variables héritées (aucune variable de moteur, de clé, de destination ni de
    // Node venue du système, cf. backend-env.ts) ; le jeton legal-api ne vient que du canal IPC ; outils de
    // documents et sqlite-vec des seules ressources embarquées (cf. backend-spawn-env.ts).
    env: buildBackendSpawnEnv({
      env: process.env,
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      desktopRoot: path.resolve(__dirname, ".."),
      values: {
        port: backendPort,
        realOllamaUrl,
        llmBaseUrl,
        embedModel: PRAXIA_EMBED_MODEL,
        // Modèle de chat : premium (cloud) > choix utilisateur persisté (onboarding/Réglages) > reco RAM. Sans ça,
        // le backend retombe sur son défaut codé en dur et l'assistant répond « model not found ».
        chatModel: premium?.chatModel ?? readSelectedChatModel(app.getPath("userData")) ?? selectedPraxiaModel.id,
        // Chemin (stable) du fichier de sélection : le backend lit le modèle À CHAUD (cf. server resolve-model.ts).
        chatModelFile: path.join(app.getPath("userData"), "chat-model.json"),
        // Proxy Premium actif : le backend relit le consentement pour écrire la vraie destination à l'audit
        // (`online`, raison `praxia-premium`). Toujours posée (vide sans proxy) : une valeur héritée ne compte pas.
        premiumLlmSettingsFile: premium ? path.join(app.getPath("userData"), PREMIUM_LLM_SETTINGS_FILENAME) : "",
        bakedOauth: BAKED_OAUTH,
        // Build d'essai sur la VRAIE base : aucune migration de schéma sans accord explicite (boîte, cf.
        // startLocalServices). Toujours posée (vide hors real-trial) : une valeur héritée ne vaut jamais accord.
        migrationConsent: devTrialMode === "real-trial" ? (approvedMigrationConsent ?? "required") : "",
        // Clé de la base, clé de licence et jetons internes : PLUS dans l'environnement du lancement (lisible par
        // `ps eww`). Le backend les demande au démarrage par le canal IPC (attachBackendSecretsBridge ci-dessous).
        secretsEnv: backendSecretsEnv(),
        ...(dataDir ? { dataDir } : {}),
        ...(selectedLegalJurisdiction ? { legalJurisdiction: selectedLegalJurisdiction } : {}),
        // Clé publique de signature des packs (app construite : fichier embarqué seulement) → le backend re-vérifie
        // l'intégrité AU RUNTIME (refuse de servir un pack juridique modifié au RAG/bibliothèque).
        ...(legalPackPublicKey ? { legalPackPublicKey } : {}),
        // Connecteurs MCP curés activés (ADR-020) → le backend les spawne en stdio au boot.
        mcpServersJson: JSON.stringify(
          resolveEnabledServers(
            loadMcpSettings(app.getPath("userData")),
            curatedConnectors({
              isPackaged: app.isPackaged,
              resourcesPath: process.resourcesPath,
              appRoot: __dirname,
            }),
          ),
        ),
        mcpExternalAccessFile: accessFilePath(app.getPath("userData")),
        // Praxia Link (mode hôte) : état synchronisé par l'IPC vers ce fichier (cf. syncHostStateFile).
        linkHostStateFile: linkHostStatePath(app.getPath("userData")),
        onlinePendingClearFile: pendingClearPath(app.getPath("userData")),
      },
    }),
    // Quatrième descripteur : canal IPC main ↔ backend (jeton legal-api). Aucun port local, aucun fichier.
    stdio: BACKEND_STDIO,
  });
  backendProcess = child;
  backendMigration.reset();
  // Avant l'écouteur « exit » ci-dessous : un arrêt en pleine migration doit être un échec quand il le lit.
  wireMigrationStatus(child, backendMigration, { show: showMigrationNotice, close: closeMigrationNotice });
  // Jeton legal-api : demandé au portail quand le backend le réclame (première recherche juridique), puis remis
  // par le canal IPC. La clé de licence est relue du trousseau à chaque demande (licence activée après le lancement).
  // Secrets de démarrage : remis une fois, à la demande du backend. Fail-secure : la clé de la base a été obtenue
  // (Touch ID) avant ce lancement (cf. garde en tête de fonction). Ne JAMAIS journaliser ces valeurs.
  attachBackendSecretsBridge(child, () => ({
    PRAXIA_DB_KEY: praxiaDbKeyHex,
    PRAXIA_LICENSE_KEY: readLicenseKey({ dir: app.getPath("userData") }),
    PRAXIA_BRIDGE_TOKEN: praxiaBridgeToken,
    PRAXIA_IMPORT_GRANT_TOKEN: praxiaImportGrantToken,
    PRAXIA_INTERNAL_TOKEN: praxiaInternalToken,
  }));
  attachLegalApiTokenBridge(child, requestLegalApiTokenForThisMac);

  child.stdout?.on("data", (buf: Buffer) => {
    process.stdout.write(`[backend] ${buf.toString()}`);
  });
  child.stderr?.on("data", (buf: Buffer) => {
    process.stderr.write(`[backend] ${buf.toString()}`);
  });
  // Supervision : 60 s de vie saine remettent le compteur de crashs à zéro,
  // pour distinguer un incident isolé d'une boucle de crash au démarrage.
  const aliveTimer = setTimeout(() => {
    backendCrashRestarts = 0;
  }, 60_000);
  aliveTimer.unref?.();
  child.on("exit", (code, signal) => {
    clearTimeout(aliveTimer);
    process.stdout.write(`[backend] exited with code ${String(code)} (signal ${String(signal)})\n`);
    // Les arrêts internes (stopBackend / restart réglages / quit) nullent
    // backendProcess AVANT d'envoyer SIGTERM : si la référence pointe encore ce
    // child, c'est une mort inattendue (signal externe, crash, OOM). Sans
    // relance, l'app devient zombie : UI vivante mais tous les appels /v1 en
    // échec jusqu'à un redémarrage manuel — vu en test réel.
    const unexpected = backendProcess === child;
    backendProcess = null;
    afterIpcDrained(child, () => decideAfterBackendExit(unexpected));
  });
  // Décision après les derniers messages IPC (m4 : sinon un échec de migration arrivé après « exit » serait relancé).
  const decideAfterBackendExit = (unexpected: boolean): void => {
    const decision = decideBackendExit({
      unexpected,
      restartsSoFar: backendCrashRestarts,
      migrationFailed: backendMigration.failure() !== null || backendMigration.consentRequest() !== null || backendMigration.keyRejected(),
    });
    if (decision.kind === "ignore") return;
    if (decision.kind === "give-up") {
      process.stdout.write("[backend] mort répétée — redémarrage auto abandonné\n");
      promptBackendDown().catch((err: unknown) => {
        process.stderr.write(`[backend] boîte moteur arrêté : ${err instanceof Error ? err.message : String(err)}\n`);
      });
      return;
    }
    const { delayMs } = decision;
    backendCrashRestarts += 1;
    process.stdout.write(`[backend] mort inattendue — redémarrage auto dans ${String(delayMs)} ms\n`);
    const t = setTimeout(() => {
      backendCrashRestartTimer = null;
      // Un start manuel (réglages, quit/relaunch) a pu passer entre-temps.
      if (backendProcess === null) void startBackend();
    }, delayMs);
    t.unref?.();
    backendCrashRestartTimer = t;
  };
  return true;
}

/**
 * Obtient la clé SQLCipher en mémoire (idempotent). Au 1er lancement : setup
 * BIP39 (pas de Touch ID, rien à protéger encore) ; ensuite : Touch ID puis
 * déchiffrement. Lève si la biométrie est refusée → le caller doit ABORTER le
 * démarrage du backend (fail-secure). La phrase de récupération du 1er lancement
 * est exposée une fois (cf. TODO Phase 4).
 */
async function obtainDbKey(dataRoot: string | null): Promise<void> {
  refuseInProbe("le déverrouillage de la base (Trousseau, Touch ID)");
  if (praxiaDbKeyHex !== null) return;
  const provider = new ElectronAuthOsProvider();
  const result = await resolveBootKey({
    dir: app.getPath("userData"),
    provider,
    promptTouchId: () => requireTouchId("Déverrouiller Praxia"),
    // Base déjà là sans clé : restauration par la phrase (RestoreRequiredError), jamais une clé neuve.
    databaseExists: isDatabaseInitialized(dataRoot),
    // Sel copié à côté de la base : la phrase seule la rouvre sur un Mac neuf.
    dataRoot,
  });
  praxiaDbKeyHex = result.dbKeyHex;
  praxiaDbSalt = { salt: result.salt, dataRoot };
  if (result.mnemonic !== undefined) {
    // SÉCURITÉ : la phrase BIP39 ne doit JAMAIS être loggée (stdout/fichier/crash-report). Elle est conservée
    // chiffrée par safeStorage dans le dossier de données jusqu'à sa confirmation (cf. db-key.ts).
    process.stdout.write(
      "[auth] Première initialisation : phrase de récupération BIP39 générée, en attente de confirmation. " +
        "Non journalisée par sécurité.\n",
    );
    // Une phrase attend désormais : l'écran (barrière de l'accueil) relit l'état.
    mainWindow?.webContents.send("praxia:recovery-status-changed");
  }
}

/**
 * Phrase de récupération en attente de confirmation (lecture répétable : rechargement, retour à l'étape,
 * relance de l'app). SÉCURITÉ : ne jamais journaliser la valeur retournée.
 */
export async function getPendingSetupMnemonic(): Promise<string | null> {
  return readPendingRecoveryPhrase({ dir: app.getPath("userData"), provider: new ElectronAuthOsProvider() });
}

/** Seul appel qui efface la phrase : déclenché par la confirmation de l'avocat (coche + bouton). */
export async function ackSetupMnemonic(): Promise<void> {
  await confirmRecoveryPhrase(app.getPath("userData"));
}

/** Phrase copiée par « Copier » : effacée du presse-papiers à 60 s, ou à la fermeture, si elle y est encore. */
const recoveryClipboard = createRecoveryClipboard({ clipboard, readPhrase: getPendingSetupMnemonic });

async function issueNativeImportGrant(paths: string[]): Promise<string> {
  const response = await fetch(`http://127.0.0.1:${backendPort}/v1/import-grants`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${praxiaBridgeToken}`,
      "Content-Type": "application/json",
      "X-Praxia-Import-Grant-Token": praxiaImportGrantToken,
    },
    body: JSON.stringify({ source_paths: paths }),
  });
  if (!response.ok) throw new Error(`import grant failed: HTTP ${response.status}`);
  const body = (await response.json()) as { import_grant?: unknown };
  if (typeof body.import_grant !== "string") throw new Error("import grant missing");
  return body.import_grant;
}

function stopBackend(): void {
  onlineProviderBackendServing = false;
  if (backendCrashRestartTimer !== null) {
    clearTimeout(backendCrashRestartTimer);
    backendCrashRestartTimer = null;
  }
  if (backendProcess !== null) {
    backendProcess.kill("SIGTERM");
    backendProcess = null;
  }
  // Coupe aussi le proxy LLM premium s'il tournait (fire-and-forget, jamais bloquant).
  if (premiumLlmProxy !== null) {
    const proxy = premiumLlmProxy;
    premiumLlmProxy = null;
    void proxy.stop().catch(() => {});
  }
}

/** Arrête le backend et ATTEND sa sortie réelle (≤ timeout) pour libérer le
 *  handle de `praxia.db` avant un swap de fichier (nécessaire sous Windows). */
async function stopBackendAndWait(timeoutMs = 5000): Promise<void> {
  const proc = backendProcess; // capture before stopBackend nulls it
  stopBackend();
  if (!proc || proc.exitCode !== null) return;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    proc.once("exit", finish);
    proc.once("close", finish);
    setTimeout(finish, timeoutMs);
  });
}

async function readOllamaVersion(port: number): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/version`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { version?: unknown };
    return typeof body.version === "string" ? body.version : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function isTcpPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, "127.0.0.1");
  });
}

async function resolveEmbeddedOllamaPort(): Promise<number> {
  if (await isTcpPortFree(DEFAULT_OLLAMA_PORT)) return DEFAULT_OLLAMA_PORT;

  const occupiedVersion = await readOllamaVersion(DEFAULT_OLLAMA_PORT);
  process.stdout.write(
    occupiedVersion === null
      ? `[ollama] 127.0.0.1:${DEFAULT_OLLAMA_PORT} is occupied; starting embedded Ollama on a Praxia fallback port\n`
      : `[ollama] ignoring external Ollama ${occupiedVersion} on 127.0.0.1:${DEFAULT_OLLAMA_PORT}; starting embedded Ollama on a Praxia fallback port\n`,
  );

  for (const port of EMBEDDED_OLLAMA_FALLBACK_PORTS) {
    if (await isTcpPortFree(port)) return port;
  }
  throw new Error(
    `Aucun port local disponible pour l'Ollama embarqué (${DEFAULT_OLLAMA_PORT}, ${EMBEDDED_OLLAMA_FALLBACK_PORTS.join(", ")})`,
  );
}

function loadExistingStorageConfig(): PraxiaStorageConfig | null {
  const configDir = app.getPath("userData");
  const existing = loadStorageConfig(configDir);
  if (existing !== null) {
    const storage = validateStorageLocation(existing.dataRoot);
    if (!storage.ok) return null;
    // Profil d'essai : revalide le dataRoot enregistré (il doit rester dans la copie), même après « Choisir le stockage ».
    const devRefusal = devProfileStorageRefusal(devDataProfileDir, existing.dataRoot);
    if (devRefusal !== null) {
      process.stderr.write(`[dev-data-profile] ${devRefusal}\n`);
      return null;
    }
    prepareStorageLayout(storage.path);
    return { ...existing, ...prepareStorageLayout(storage.path) };
  }
  return null;
}

function currentLegalSettings(): PraxiaLegalSettings {
  if (praxiaLegalSettings === null) {
    praxiaLegalSettings = loadLegalSettings(app.getPath("userData"));
  }
  return praxiaLegalSettings;
}

function legalPackRepositoryConfig(): { repositoryBaseUrl: string; signaturePublicKey: string } | null {
  return resolveLegalPackRepositoryConfig({
    env: endpointEnv(),
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    electronDir: __dirname,
  });
}

function legalPackManager() {
  const config = legalPackRepositoryConfig();
  if (praxiaStorage === null || config === null) return null;
  // Progression continue par octets. Double throttle : par palier de 1 % ET par
  // temps (~800 ms) — 1 % d'un pack multi-Go ≈ 15-20 s, or un indicateur qui se
  // monte (fin d'onboarding) attendrait l'événement suivant sans le plancher
  // temporel : il apparaissait « en retard ».
  let lastSentPercent = -1;
  let lastSentAtMs = 0;
  return createLegalPackManager({
    dataRoot: praxiaStorage.dataRoot,
    repositoryBaseUrl: config.repositoryBaseUrl,
    signaturePublicKey: config.signaturePublicKey,
    authorizeArtifactDownload: requestPackDownloadAuth,
    onDownloadProgress: ({ bytesDownloaded, totalBytes, version }) => {
      if (totalBytes <= 0) return;
      // Le download occupe 0→89 % ; decompress = 90 %, index = 94 %, done = 100 %.
      const percent = Math.min(89, Math.floor((bytesDownloaded / totalBytes) * 89));
      const now = Date.now();
      if (percent === lastSentPercent && now - lastSentAtMs < 800) return;
      lastSentPercent = percent;
      lastSentAtMs = now;
      sendLegalPackInstallProgress({ percent, phase: "download", bytesDownloaded, totalBytes, version });
    },
    onInstallPhase: (phase, version) => {
      // decompress = 89→93, index = 93→99 (download occupait 0→89).
      sendLegalPackInstallProgress({ percent: phase === "decompress" ? 90 : 94, phase, version });
    },
  });
}

const PORTAL_DEFAULT = PORTAL_DEFAULT_URL;

// Identifiants OAuth publics bakés au build (define esbuild TOUJOURS posé par scripts/bundle-electron.mjs ; absent
// hors bundle, p. ex. sous tsc). Global, pas `process.env` : rien ne peut le fournir au lancement.
declare const __PRAXIA_BAKED_OAUTH__: Readonly<Record<string, string>> | undefined;
const BAKED_OAUTH: Readonly<Record<string, string>> =
  typeof __PRAXIA_BAKED_OAUTH__ === "undefined" ? {} : __PRAXIA_BAKED_OAUTH__;

/**
 * Environnement à lire pour choisir une destination réseau. App construite : aucune adresse héritée (portail, service
 * juridique, Premium, dépôt des packs) ; l'adresse du build est utilisée (cf. network-destinations.ts).
 */
function endpointEnv(): NodeJS.ProcessEnv {
  return destinationEnv(process.env, app.isPackaged);
}

/** URL du portail (https obligatoire hors boucle locale) ; app construite : toujours le portail du build. */
function resolvePortalUrl(): string {
  return resolvePortalUrlFromEnv(endpointEnv());
}

/**
 * Prouve le droit aux mises à jour (licence ACTIVE) auprès du portail et renvoie
 * l'en-tête `Authorization: Bearer <token>` à injecter sur le téléchargement des
 * artefacts payants du pack. Le portail vérifie la licence en ligne à chaque MAJ
 * (ne se fie pas qu'au cache local de 7 jours). Lève si aucune licence ou si le
 * portail refuse (402) — la MAJ est alors bloquée plutôt que de tenter un
 * téléchargement qui échouera en 401. La clé de licence n'est JAMAIS loggée.
 */
async function requestPackDownloadAuth(): Promise<import("./legal-pack-manager.js").ArtifactDownloadAuthorization> {
  const dir = app.getPath("userData");
  const key = readLicenseKey({ dir });
  if (!key) throw new Error("updates_not_entitled");
  const portalUrl = resolvePortalUrl();
  const response = await fetch(`${portalUrl}/api/pack-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, deviceId: getDeviceId(dir) }),
  });
  if (!response.ok) throw new Error("updates_not_entitled");
  const data = (await response.json()) as {
    token?: unknown;
    cdn?: { baseUrl?: unknown; query?: unknown };
  };
  if (typeof data.token !== "string" || data.token.length === 0) {
    throw new Error("updates_not_entitled");
  }
  // Accès CDN signé (optionnel) : les artefacts partent alors du POP — débit
  // décuplé vs la route origine↔client (mesuré : 2,4 Mo/s origine). Le manager
  // retombe sur l'origine + Bearer au moindre échec CDN.
  const cdn =
    typeof data.cdn?.baseUrl === "string" &&
    data.cdn.baseUrl.startsWith("https://") &&
    typeof data.cdn.query === "string" &&
    data.cdn.query.length > 0
      ? { baseUrl: data.cdn.baseUrl, query: data.cdn.query }
      : undefined;
  return {
    headers: { Authorization: `Bearer ${data.token}` },
    ...(cdn ? { cdn } : {}),
  };
}

async function getLegalKnowledgeStatus() {
  const settings = currentLegalSettings();
  const selectedJurisdictionId = settings.selectedJurisdictionId;
  const repositoryConfigured = legalPackRepositoryConfig() !== null;
  const manager = legalPackManager();
  const pack =
    praxiaStorage !== null && selectedJurisdictionId !== null
      ? manager !== null
        ? await manager.getStatus(selectedJurisdictionId)
        : { status: "not_installed" as const, jurisdictionId: selectedJurisdictionId }
      : null;
  return {
    selectedJurisdictionId,
    selectedAt: settings.selectedAt,
    lastUpdateCheckAt: settings.lastUpdateCheckAt,
    dismissedBannerVersion: settings.dismissedBannerVersion,
    notifyOnLibraryUpdate: settings.notifyOnLibraryUpdate,
    repositoryConfigured,
    storageConfigured: praxiaStorage !== null,
    pack,
  };
}

async function restartBackendForLegalSettings(): Promise<void> {
  if (backendProcess === null) return;
  stopBackend();
  const started = await startBackend();
  if (!started) throw new Error("Le bridge Praxia n'a pas été trouvé.");
  const ready = await waitForBackend();
  if (!ready) {
    stopBackend();
    throw new Error(`Impossible de relancer http://localhost:${backendPort}/health après changement du pays.`);
  }
}

async function setLegalJurisdiction(jurisdictionId: unknown) {
  if (!isJurisdictionId(jurisdictionId)) throw new Error("Pays juridique non supporté par Praxia");
  praxiaLegalSettings = saveLegalJurisdiction(app.getPath("userData"), jurisdictionId);
  await restartBackendForLegalSettings();
  return getLegalKnowledgeStatus();
}

/** Demande au portail un jeton de la bibliothèque en ligne avec la licence de ce poste. */
function requestLegalApiTokenForThisMac() {
  return requestLegalApiToken({
    // App construite : la clé de licence ne part qu'au portail officiel, jamais vers une adresse de l'environnement.
    portalUrl: app.isPackaged ? PORTAL_DEFAULT : resolvePortalUrl(),
    licenseKey: readLicenseKey({ dir: app.getPath("userData") }),
    deviceId: getDeviceId(app.getPath("userData")),
  });
}

export interface LocalLegalPackRemovalStatus {
  /** Un pack local vérifié est présent sur ce poste. */
  present: boolean;
  /** Espace récupéré par la suppression (octets). */
  bytes: number;
  canRemove: boolean;
  reason?: RemovalOfferReason;
}

/**
 * Pack local encore sur le disque, et la suppression peut-elle être proposée ? Elle ne l'est que si la recherche en
 * ligne fonctionne réellement sur ce poste (serveur joignable ET jeton obtenu) : sinon l'avocat perdrait son seul
 * accès au droit. Le portail n'est appelé que si un pack est présent.
 */
async function localLegalPackRemovalStatus(
  jurisdictionId: string = currentLegalSettings().selectedJurisdictionId ?? "FR",
): Promise<LocalLegalPackRemovalStatus> {
  const plan = await planLocalPackRemoval({ dataRoot: praxiaStorage?.dataRoot, jurisdictionId });
  if (!plan.ok || plan.targets.length === 0) return { present: false, bytes: 0, canRemove: false };
  const packStillUsed = legalPackStillUsed(jurisdictionId);
  let serverReachable = false;
  let tokenObtained = false;
  if (!packStillUsed) {
    serverReachable = (await fetchLegalApiHealth({ url: legalApiHealthUrl(endpointEnv()) })).kind === "ok";
    if (serverReachable) {
      const outcome = await requestLegalApiTokenForThisMac().catch(() => null);
      tokenObtained = outcome !== null && "token" in outcome;
    }
  }
  const offer = removalOffer({ packStillUsed, serverReachable, tokenObtained });
  return { present: true, bytes: plan.bytes, canRemove: offer.offer, ...(offer.offer ? {} : { reason: offer.reason }) };
}

/**
 * Supprime le pack local à la demande explicite de l'avocat. Aucun chemin ne vient du renderer : tout est résolu et
 * revérifié ici (périmètre fermé de `local-legal-pack-removal.ts`), et la condition « recherche en ligne
 * fonctionnelle » est rejouée juste avant d'effacer.
 */
async function removeLocalLegalPack(): Promise<
  { status: "removed"; bytes: number } | { status: "nothing_to_remove" } | { status: "refused"; reason: string; alreadyRemoved?: number }
> {
  const jurisdictionId = currentLegalSettings().selectedJurisdictionId ?? "FR";
  // Même verrou que l'installation : jamais de suppression pendant qu'un pack s'installe. La condition « recherche en
  // ligne fonctionnelle » est rejouée DANS le verrou, pour la même juridiction, juste avant d'effacer.
  const result = await legalInstallMutex.runExclusive(jurisdictionId, async () => {
    const status = await localLegalPackRemovalStatus(jurisdictionId);
    if (!status.present) return { status: "nothing_to_remove" as const };
    if (!status.canRemove) return { status: "blocked" as const, reason: status.reason ?? "online_not_working" };
    return removeLocalPack({ dataRoot: praxiaStorage?.dataRoot, jurisdictionId });
  });
  if (result.status === "blocked") return { status: "refused", reason: result.reason };
  if (result.status === "refused") {
    // Refus après effacement partiel : on le dit (nombre de dossiers déjà supprimés), l'écran ne doit pas laisser croire « rien fait ».
    return {
      status: "refused",
      reason: result.refusal,
      ...(result.alreadyRemoved ? { alreadyRemoved: result.alreadyRemoved.length } : {}),
    };
  }
  if (result.status === "nothing_to_remove") return result;
  console.warn(`[legal-pack] pack local supprimé à la demande de l'utilisateur (${result.paths.length} dossier(s))`);
  return { status: "removed", bytes: result.bytes };
}

/** Le pack local de cette juridiction sert-il encore ? Non pour la France quand la bibliothèque en ligne est en service. */
function legalPackStillUsed(jurisdictionId: string): boolean {
  return packUpdateCheckApplies({ jurisdictionId, onlineLibraryInService: legalApiHealthUrl(endpointEnv()) !== null });
}

async function installSelectedLegalKnowledge() {
  // Chaque skip est loggé : un install qui ne part pas SANS trace a coûté des
  // heures de diagnostic (l'UI ne reçoit rien, le réseau ne bouge pas).
  const skip = (
    reason:
      | "not_selected"
      | "updates_not_entitled"
      | "storage_not_configured"
      | "repository_not_configured"
      | "insufficient_disk"
      | "online_library",
    detail?: string,
  ) => {
    console.warn(`[legal-pack] install skipped: ${detail ?? reason}`);
    return { status: "skipped" as const, reason, ...(detail === undefined ? {} : { detail }) };
  };
  const settings = currentLegalSettings();
  if (settings.selectedJurisdictionId === null) {
    return skip("not_selected");
  }
  // Garde unique côté main : bibliothèque en ligne en service pour la France → le pack local n'est plus consulté,
  // aucun téléchargement ne part, d'où qu'il soit demandé (accueil, activation de licence, Réglages).
  if (!legalPackStillUsed(settings.selectedJurisdictionId)) {
    return skip("online_library");
  }
  // Abonnement expiré (lapse) : accès conservé mais MAJ des bases juridiques
  // bloquées tant que l'année n'est pas repayée. Vérif sans réseau (cache local).
  if (!readLicenseState({ dir: app.getPath("userData"), now: Date.now() }).updatesAllowed) {
    return skip("updates_not_entitled");
  }
  if (praxiaStorage === null) {
    return skip("storage_not_configured");
  }
  const manager = legalPackManager();
  if (manager === null) {
    return skip("repository_not_configured");
  }
  // Capturé ici pour préserver le narrowing non-null à l'intérieur de la closure.
  const jurisdictionId = settings.selectedJurisdictionId;
  // Mutex global par juridiction : empêche deux installs concurrentes (ex. reprise
  // au boot + double-clic utilisateur) d'écrire dans le même stagingDir simultanément.
  return legalInstallMutex.runExclusive(jurisdictionId, async () => {
    // Progression vers le renderer (indicateur TopBar + step Prêt du wizard).
    // Le manager émet le détail (download continu, puis decompress/index via
    // onInstallPhase) ; ici on borne le cycle : 0 % au départ, puis `done` en
    // succès ou `error` + message en échec — JAMAIS « done » sur un échec, sinon
    // l'UI affiche « prête » alors que rien n'est installé (vu en test réel).
    sendLegalPackInstallProgress({ percent: 0, phase: "download" });
    try {
      const result = await manager.installUpdate({
        jurisdictionId,
        currentAppVersion: app.getVersion(),
      });
      praxiaLegalSettings = saveLegalUpdateCheck(app.getPath("userData"));
      // Chiffrement-au-repos IMMÉDIAT du Cœur fraîchement posé, avec la clé EXPLICITE
      // (en mémoire). L'activate ne peut PAS chiffrer : il lit la clé via
      // resolveLegalPackKeyHex() → process.env.PRAXIA_DB_KEY, qui n'est JAMAIS posé sur
      // le process main (la clé n'est passée qu'à l'env du backend). Sans ce chiffrement
      // ici, le search.sqlite reste PLAINTEXT et la lecture chiffrée (clé du coffre)
      // renvoie [] → recherche cassée jusqu'au prochain boot (sweep). On chiffre donc
      // tout de suite pour que la bibliothèque marche DÈS la fin de l'install, sans
      // redémarrage. Best-effort : le sweep de boot (migrateLegalPackEncryption) au
      // démarrage reste le filet de sécurité si ceci échoue.
      if (result.status === "installed" && praxiaDbKeyHex !== null && praxiaStorage !== null) {
        try {
          sendLegalPackInstallProgress({ percent: 100, phase: "index" });
          await migrateLegalPackEncryption({ dataRoot: praxiaStorage.dataRoot, keyHex: praxiaDbKeyHex });
        } catch (err) {
          console.error("[legal-pack] chiffrement post-install échoué (filet: sweep boot):", String(err));
        }
      }
      sendLegalPackInstallProgress({ percent: 100, phase: "done" });
      // Le Cœur est posé → la bibliothèque est utilisable MAINTENANT. On enchaîne
      // l'installation des paliers additionnels (jurisprudence) EN ARRIÈRE-PLAN,
      // sans bloquer ce retour : l'utilisateur travaille pendant le téléchargement,
      // et la recherche multi-paliers fera remonter la jurisprudence une fois prête.
      if (result.status === "installed") {
        installAdditionalLegalTiersInBackground(manager, jurisdictionId);
      }
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Préflight disque du manager : le volume ne peut pas contenir l'empreinte
      // installée (~30 Go réels vs 3,6 Go téléchargés) → skip lisible avec les Go
      // du refus, pas un crash opaque.
      // Message d'écran sans la cause brute (chemin, code système) : voir legal-pack-install-error.ts.
      sendLegalPackInstallProgress({ percent: 100, phase: "error", message: legalPackInstallErrorMessage(message) });
      if (isDiskRefusal(message)) {
        return skip("insufficient_disk", message);
      }
      throw err;
    }
  });
}

// Installe les paliers additionnels (jurisprudence) EN FOND après que le Cœur est
// prêt. Fire-and-forget : ne bloque jamais l'install du Cœur ni la fenêtre, et ne
// propage jamais d'erreur (un palier raté est re-tenté au prochain lancement —
// installSingleTier saute ce qui est déjà à jour). Une progression dédiée par
// palier est émise (l'UI peut afficher « jurisprudence en cours » ; sinon ignorée).
function installAdditionalLegalTiersInBackground(
  manager: NonNullable<ReturnType<typeof legalPackManager>>,
  jurisdictionId: Parameters<typeof manager.installAdditionalTiers>[0]["jurisdictionId"],
): void {
  void (async () => {
    try {
      // Mutex par juridiction : sérialise avec installSelectedLegalKnowledge pour
      // la même clé, évitant toute collision sur le stagingDir partagé.
      const results = await legalInstallMutex.runExclusive(jurisdictionId, () =>
        manager.installAdditionalTiers({
          jurisdictionId,
          currentAppVersion: app.getVersion(),
        }),
      );
      const failed = results.filter((r) => r.status === "failed");
      if (failed.length > 0) {
        console.error("[legal-pack] échec d'installation de palier (réessai au prochain lancement):", failed);
      }
      // Chiffrement-au-repos des paliers (jurisprudence) fraîchement posés, clé EXPLICITE
      // (même cause que le Cœur : l'activate ne peut pas chiffrer sans process.env). Sans
      // ça l'index de jurisprudence resterait PLAINTEXT → recherche jurisprudence vide
      // jusqu'au prochain boot. Best-effort (le sweep de boot reste le filet).
      if (praxiaDbKeyHex !== null && praxiaStorage !== null) {
        try {
          await migrateLegalPackEncryption({ dataRoot: praxiaStorage.dataRoot, keyHex: praxiaDbKeyHex });
        } catch (err) {
          console.error("[legal-pack] chiffrement post-paliers échoué (filet: sweep boot):", String(err));
        }
      }
      sendLegalPackInstallProgress({
        percent: 100,
        phase: failed.length > 0 ? "tier_partial" : "tier_done",
      });
    } catch (err) {
      // Best-effort : le Cœur reste utilisable, on retentera au prochain lancement.
      console.error("[legal-pack] installation des paliers en fond échouée:", err);
    }
  })();
}

function sendLegalPackInstallProgress(p: {
  percent: number;
  phase: string;
  bytesDownloaded?: number;
  totalBytes?: number;
  message?: string;
  /** Version réelle du manifeste en cours d'installation (affichée dans l'UI). */
  version?: string;
}): void {
  // Fenêtre fermée/détruite pendant une install longue : un send qui throw ne
  // doit JAMAIS faire échouer l'install elle-même (callbacks dans installUpdate).
  try {
    mainWindow?.webContents.send("legal-pack:install-progress", p);
  } catch {
    // Progression perdue, install préservée.
  }
}

/**
 * Lit l'instantané RAM/swap réel (Electron `process.getSystemMemoryInfo`) et pousse
 * l'état de santé perf au renderer (pastille + conseils). Garde si la fenêtre ou le
 * stockage ne sont pas prêts — pas de faux signal avant que l'app soit utilisable.
 */
async function emitPerformanceState(): Promise<void> {
  if (mainWindow === null || praxiaStorage === null) return;
  const mem = process.getSystemMemoryInfo();
  // macOS : verdict de pression de l'OS (autoritatif). null ailleurs → l'advisor
  // retombe sur l'heuristique free/swap (significative sur Linux/Windows).
  const pressureLevel = await readMemoryPressureLevel();
  if (mainWindow === null) return; // fenêtre fermée pendant l'await
  const state = assessHealth(
    {
      totalBytes: os.totalmem(),
      freeBytes: mem.free * 1024,
      swapUsedBytes: (mem.swapTotal - mem.swapFree) * 1024,
      swapTotalBytes: mem.swapTotal * 1024,
      ...(pressureLevel !== null ? { pressureLevel } : {}),
    },
    { id: selectedPraxiaModel.id, weightBytes: selectedPraxiaModel.sizeBytes },
  );
  // Le contexte affiché = num_ctx EFFECTIF au spawn (incl. override utilisateur),
  // pas la reco brute recalculée par assessHealth → cohérent avec la jauge.
  mainWindow.webContents.send("praxia:performance-state", { ...state, contextLength: currentContextLength });
}

/**
 * Vérifie en arrière-plan si une mise à jour du pack juridique est disponible et,
 * le cas échéant, NOTIFIE le renderer (jamais d'installation automatique). Gated
 * par l'intervalle (6h) et par l'éligibilité abonnement (`updatesAllowed`), comme
 * le chemin manuel `installSelectedLegalKnowledge`. Toute erreur est avalée (un
 * échec de check ne doit jamais planter ni interrompre l'app).
 */
async function checkLegalPackUpdate(nowMs: number): Promise<void> {
  if (!shouldCheckNow({ lastCheckMs: lastLegalCheckMs, nowMs, intervalMs: LEGAL_CHECK_INTERVAL_MS })) return;
  try {
    const settings = currentLegalSettings();
    if (settings.selectedJurisdictionId === null) return;
    // Bibliothèque en ligne en service pour la France : le pack local n'est plus consulté, aucune mise à jour proposée.
    if (!legalPackStillUsed(settings.selectedJurisdictionId)) return;
    const manager = legalPackManager();
    if (manager === null) return; // session verrouillée : backend pas prêt → on RE-essaiera
    const plan = await manager.planUpdate({
      jurisdictionId: settings.selectedJurisdictionId,
      currentAppVersion: app.getVersion(),
    });
    // Ne consommer le budget 6h qu'APRÈS un check réellement abouti : un check
    // tenté pendant que la session est verrouillée (manager null) ou sans
    // juridiction ne doit pas bloquer le prochain check (post-déverrouillage).
    lastLegalCheckMs = nowMs;
    const updatesAllowed = readLicenseState({ dir: app.getPath("userData"), now: Date.now() }).updatesAllowed;
    const decision = decideAutoUpdate({ updatesAllowed, plan });
    if (decision.kind === "offer") {
      mainWindow?.webContents.send("legal-pack:update-available", {
        jurisdictionId: settings.selectedJurisdictionId,
        targetVersion: decision.targetVersion,
        totalBytes: decision.totalBytes,
      });
      // Notification « nouvelle version + changelog » (fire-and-forget, isolée :
      // un échec ici ne casse jamais le check de MAJ existant).
      void maybeNotifyNewLibraryVersion(settings.selectedJurisdictionId, decision.targetVersion);
    }
  } catch (err) {
    // Fail-safe : un check de mise à jour qui échoue ne doit jamais interrompre l'app.
    process.stderr.write(`[legal-pack] auto update check failed: ${String(err)}\n`);
  }
}

/** Restaure + met au premier plan la fenêtre principale (clic sur notif OS). */
function focusMainWindow(): void {
  if (mainWindow === null) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

async function fetchReleaseNotes(jurisdictionId: string, version: string): Promise<ReleaseNotes | null> {
  const portalUrl = resolvePortalUrl();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(releaseNotesUrl(portalUrl, jurisdictionId, version), {
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return parseReleaseNotes(await response.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Notifie l'utilisateur (notif OS native + événement renderer pour le bandeau)
 * d'une NOUVELLE version de la bibliothèque, une seule fois par version. Le commit
 * de la dédup (`lastNotifiedVersion`) est posé même si le fetch du changelog
 * échoue → pas de re-notification toutes les 6 h sur un portail capricieux.
 */
async function maybeNotifyNewLibraryVersion(jurisdictionId: string, targetVersion: string): Promise<void> {
  try {
    const settings = currentLegalSettings();
    if (
      !shouldNotifyNewVersion({
        targetVersion,
        lastNotifiedVersion: settings.lastNotifiedVersion,
        notifyEnabled: settings.notifyOnLibraryUpdate,
      })
    ) {
      return;
    }

    const releaseNotes = await fetchReleaseNotes(jurisdictionId, targetVersion);

    if (Notification.isSupported()) {
      const notification = new Notification({
        title: "Bibliothèque juridique mise à jour",
        body: `Nouvelle version v${targetVersion} disponible — voir les nouveautés.`,
        silent: false,
      });
      notification.on("click", () => {
        focusMainWindow();
        mainWindow?.webContents.send("legal-pack:open-changelog", { version: targetVersion });
      });
      notification.show();
    }

    mainWindow?.webContents.send("legal-pack:new-version", {
      jurisdictionId,
      version: targetVersion,
      releaseNotes,
    });

    praxiaLegalSettings = saveLegalNotifiedVersion(app.getPath("userData"), targetVersion);
  } catch (err) {
    process.stderr.write(`[legal-pack] new-version notification failed: ${String(err)}\n`);
  }
}

/**
 * Vérification À LA DEMANDE (déclenchée par l'utilisateur depuis les réglages) de
 * la disponibilité d'une mise à jour du pack juridique + de l'éligibilité
 * abonnement. Contrairement à `checkLegalPackUpdate`, ce chemin n'est PAS gated
 * par l'intervalle 6h. Fail-safe : toute erreur renvoie `updateAvailable:false`
 * (ne jette jamais vers le renderer).
 */
async function checkLegalKnowledgeUpdate(): Promise<LegalPackUpdateCheck> {
  const updatesAllowed = readLicenseState({ dir: app.getPath("userData"), now: Date.now() }).updatesAllowed;
  const fallback: LegalPackUpdateCheck = { currentVersion: null, updateAvailable: false, targetVersion: null, totalBytes: 0, updatesAllowed };
  try {
    const settings = currentLegalSettings();
    if (settings.selectedJurisdictionId === null) return fallback;
    // Bibliothèque en ligne en service pour la France : le pack local n'est plus lu, son manifeste non plus.
    if (!legalPackStillUsed(settings.selectedJurisdictionId)) return fallback;
    const manager = legalPackManager();
    if (manager === null) return fallback;
    const plan = await manager.planUpdate({
      jurisdictionId: settings.selectedJurisdictionId,
      currentAppVersion: app.getVersion(),
    });
    return summarizeUpdateCheck({ updatesAllowed, plan });
  } catch (err) {
    process.stderr.write(`[legal-pack] on-demand update check failed: ${String(err)}\n`);
    return fallback;
  }
}

async function chooseStorageConfig(focused: BrowserWindow | null, request: StorageChoiceRequest | null = null): Promise<
  | { configured: true; dataRoot: string; restarted: boolean }
  | { configured: false; canceled: true }
  | {
      configured: false;
      code: StorageRefusalCode;
      availableBytes?: number;
      requiredBytes?: number;
    }
> {
  // Spec #643 §3.3 : le renderer ne reçoit qu'un code (phrase fixe de son côté) ; la raison technique va au journal,
  // sans le chemin choisi par l'avocat.
  const refuse = (code: StorageRefusalCode, reason: string) => {
    process.stderr.write(`[storage] dossier refusé (${code}) : ${reason}\n`);
    return { configured: false as const, code };
  };
  if (probeDir !== null) return refuse("probe-mode", "mode sonde");
  // Données d'essai : l'emplacement déjà choisi ne se change pas (la boîte ne s'ouvre même pas).
  const trialLocked = trialModeRefusal({
    trialMode: devTrialMode !== null,
    alreadyConfigured: praxiaStorage !== null,
    profileRefusal: null,
  });
  if (trialLocked !== null) return refuse(trialLocked.code, trialLocked.reason);
  // Profil d'essai : la boîte s'ouvre dans la copie, et tout dossier hors de la copie est refusé ci-dessous.
  const defaultPath = devDataProfileDir ?? path.join(os.homedir(), "Praxia Data");
  const selected = focused ? await dialog.showOpenDialog(focused, {
    title: "Choisir le stockage Praxia",
    properties: ["openDirectory", "createDirectory"],
    defaultPath,
    buttonLabel: "Utiliser ce dossier",
  }) : await dialog.showOpenDialog({
    title: "Choisir le stockage Praxia",
    properties: ["openDirectory", "createDirectory"],
    defaultPath,
    buttonLabel: "Utiliser ce dossier",
  });
  if (selected.canceled || !selected.filePaths[0]) return { configured: false, canceled: true };
  // Chemin réel enregistré (liens résolus) : un lien remplacé plus tard ne peut pas faire viser un autre dossier.
  let chosen = selected.filePaths[0];
  try {
    chosen = realpathSync(chosen);
  } catch {
    // dossier disparu entre la boîte et ici : validateStorageLocation le refuse ci-dessous
  }
  const trialRefusal = trialModeRefusal({
    trialMode: devTrialMode !== null,
    alreadyConfigured: false,
    profileRefusal: devProfileStorageRefusal(devDataProfileDir, chosen),
  });
  if (trialRefusal !== null) return refuse(trialRefusal.code, trialRefusal.reason);

  // Espace exigé = lignes bloquantes du calcul de l'accueil (storage-requirement) ; le dossier personnel
  // (anonymisation, non bloquante) n'est pas vérifié ici.
  const requirement = storageRequirementFor(request);
  const homeDir = app.getPath("home");
  const sameVolume = await isSameVolume(chosen, homeDir);
  const storage = validateStorageLocation(chosen, {
    minFreeBytes: requiredBytesOnDataVolume(requirement, sameVolume),
  });
  if (!storage.ok) {
    return {
      ...refuse(storage.code ?? "unknown", (storage.reason ?? "raison inconnue").replaceAll(storage.path, "<dossier choisi>").replaceAll(chosen, "<dossier choisi>")),
      ...(storage.availableBytes !== undefined ? { availableBytes: storage.availableBytes } : {}),
      ...(storage.requiredBytes !== undefined ? { requiredBytes: storage.requiredBytes } : {}),
    };
  }

  const servicesWereRunning =
    backendProcess !== null || ollamaManager !== null;
  if (servicesWereRunning) {
    stopBackend();
    await stopOllama().catch(() => undefined);
  }

  // La clé et le sel en mémoire valaient pour l'ancien dossier : le prochain démarrage les redécide (Touch ID).
  praxiaDbKeyHex = null;
  praxiaDbSalt = null;
  praxiaStorage = saveStorageConfig(app.getPath("userData"), storage.path);
  return { configured: true, dataRoot: praxiaStorage.dataRoot, restarted: servicesWereRunning };
}

function currentAppBundlePath(): string | null {
  let cursor = process.execPath;
  while (cursor !== path.dirname(cursor)) {
    if (cursor.endsWith(".app")) return cursor;
    cursor = path.dirname(cursor);
  }
  return null;
}

function buildCurrentUninstallPreview(): UninstallPreview {
  return buildUninstallPreview({
    homeDir: os.homedir(),
    storage: praxiaStorage,
    userDataDir: app.getPath("userData"),
    preferencesPath: path.join(os.homedir(), "Library", "Preferences", "com.illith.praxia.plist"),
    webKitDir: path.join(os.homedir(), "Library", "WebKit", "com.illith.praxia"),
    appBundlePath: app.isPackaged ? currentAppBundlePath() : null,
  });
}

function selectUninstallTargets(preview: UninstallPreview, targetIds: unknown): UninstallTarget[] {
  if (!Array.isArray(targetIds) || targetIds.some((id) => typeof id !== "string")) {
    throw new Error("Sélection de désinstallation invalide.");
  }
  const requested = new Set(targetIds as string[]);
  const known = new Set(preview.targets.map((target) => target.id));
  for (const id of requested) {
    if (!known.has(id)) throw new Error(`Cible de désinstallation inconnue : ${id}`);
  }
  return preview.targets.map((target) => ({
    ...target,
    selected: target.exists && requested.has(target.id),
  }));
}

async function confirmNativeUninstall(targets: UninstallTarget[], focused: BrowserWindow | null): Promise<boolean> {
  const selected = targets.filter((target) => target.selected);
  const message = `Praxia va quitter puis supprimer ${selected.length} élément(s) sélectionné(s).`;
  const options: Electron.MessageBoxOptions = {
    type: "warning",
    buttons: ["Annuler", "Désinstaller"],
    defaultId: 0,
    cancelId: 0,
    title: "Désinstaller Praxia",
    message,
    detail:
      "Cette action retire les données locales sélectionnées. Elle ne peut pas être annulée depuis Praxia.",
  };
  const result = focused ? await dialog.showMessageBox(focused, options) : await dialog.showMessageBox(options);
  return result.response === 1;
}

async function startUninstallHelper(targets: UninstallTarget[]): Promise<{ started: true; logPath: string }> {
  const selected = targets.filter((target) => target.selected);
  const deleteTargets = selected.filter((target) => target.removalMode === "delete");
  const emptyDirs = selected.filter((target) => target.removalMode === "empty-dir-only").map((target) => target.path);
  if (deleteTargets.length === 0 && emptyDirs.length === 0) {
    throw new Error("Aucun élément sélectionné pour la désinstallation.");
  }

  const helperDir = mkdtempSync(path.join(os.tmpdir(), "praxia-uninstall-"));
  const logPath = path.join(helperDir, "uninstall.log");
  const scriptPath = path.join(helperDir, "cleanup.zsh");
  const script = createUninstallScript({
    appPid: process.pid,
    logPath,
    targets: deleteTargets,
    emptyDirs,
  });
  writeFileSync(scriptPath, script, { encoding: "utf8", mode: 0o700 });
  chmodSync(scriptPath, 0o700);

  spawn("/bin/zsh", [scriptPath], {
    detached: true,
    stdio: "ignore",
  }).unref();

  setTimeout(() => app.quit(), 250);
  return { started: true, logPath };
}

/** Le dossier de données a changé pendant le démarrage : rien n'est lancé sur l'un ou l'autre ; « Réessayer » repart. */
class DataRootChangedError extends BootServiceError {
  constructor() {
    super("Le dossier de données a changé pendant le démarrage. Réessayez.");
  }
}

/** Dossier changé depuis le début du démarrage : clé et sel de l'ancien dossier oubliés, démarrage abandonné. */
function abandonIfDataRootChanged(dataRootAtStart: string): void {
  if (praxiaStorage?.dataRoot === dataRootAtStart) return;
  praxiaDbKeyHex = null;
  praxiaDbSalt = null;
  throw new DataRootChangedError();
}

async function startLocalServices(healthTimeoutMs = 15_000): Promise<{ ready: true }> {
  refuseInProbe("le démarrage des services locaux");
  if (backendProcess !== null) return { ready: true };
  // Charte non finalisée : seul l'accueil démarre les services (cf. charter-start-gate.ts). Avant Touch ID.
  await charterStartGate.assertStartAllowed();
  if (praxiaStorage === null) throw new Error("Stockage Praxia non configuré");
  // Dossier capturé une fois : la clé, son sel et la copie après preuve portent sur CE dossier, même s'il change
  // pendant les attentes qui suivent.
  const dataRootAtStart = praxiaStorage.dataRoot;

  // Fail-secure : Touch ID + déchiffrement AVANT tout démarrage de service.
  // Si la biométrie est refusée, resolveBootKey lève et on ne lance rien.
  await obtainDbKey(dataRootAtStart);

  try {
    await startOllama();
  } catch (err) {
    if (err instanceof OllamaBinaryMissingError) throw err;
    throw new BootServiceError(err instanceof Error ? err.message : String(err), { cause: err });
  }

  abandonIfDataRootChanged(dataRootAtStart);
  const backendStarted = await startBackend(dataRootAtStart);
  if (!backendStarted) {
    abandonIfDataRootChanged(dataRootAtStart);
    throw new Error("Le bridge Praxia n'a pas été trouvé.");
  }
  const ready = await waitForBackend(healthTimeoutMs);
  if (!ready) {
    // Attend la sortie réelle du backend : une nouvelle tentative relance le
    // même port, il doit être libéré.
    await stopBackendAndWait();
    // La base existante a refusé la clé (signal du serveur) : distinct d'une panne, rien n'a été modifié.
    if (backendMigration.keyRejected()) throw new DbKeyRejectedError();
    // Build d'essai sur la vraie base : le serveur attend l'accord avant de migrer (rien n'a été modifié).
    const consent = backendMigration.consentRequest();
    if (consent !== null && devTrialMode === "real-trial") {
      const dialogSpec = migrationConsentDialog(consent);
      const options = {
        type: "warning" as const,
        title: devProfileWindowTitle(true, "Praxia", "real-trial"),
        message: dialogSpec.message,
        detail: dialogSpec.detail,
        buttons: dialogSpec.buttons,
        defaultId: dialogSpec.defaultId,
        cancelId: dialogSpec.cancelId,
        noLink: true,
      };
      const win = mainWindow !== null && !mainWindow.isDestroyed() ? mainWindow : null;
      const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
      if (response === dialogSpec.confirmId) {
        approvedMigrationConsent = migrationConsentValue(consent);
        process.stdout.write(`[backend] build d'essai : mise à jour de la vraie base acceptée (${approvedMigrationConsent})\n`);
        return startLocalServices(healthTimeoutMs);
      }
      app.quit();
      throw new MigrationConsentDeclinedError("Mise à jour de la vraie base refusée : rien n'a été modifié.");
    }
    // Échec de migration signalé par le serveur : son message pour l'avocat (données intactes ou restaurées,
    // copie de sécurité, espace disque) remplace le message technique dans la boîte de démarrage.
    const migrationFailure = backendMigration.failure();
    throw new BootServiceError(
      migrationFailure ??
        `Impossible de joindre http://localhost:${backendPort}/health après ${Math.round(healthTimeoutMs / 1000)} s.`,
    );
  }
  // Serveur prêt : la migration acceptée est faite. L'accord ne doit pas resservir (ex. base restaurée du coffre).
  approvedMigrationConsent = null;
  // La base s'est ouverte : une clé restaurée est désormais prouvée, puis le sel qui a servi est recopié (sur ce Mac
  // s'il y manque, à côté de la base s'il y manque ou diffère). Échec du marquage ou dossier changé → aucune copie.
  await afterDatabaseOpened({
    dir: app.getPath("userData"),
    dataRoot: dataRootAtStart,
    usedSalt: praxiaDbSaltFor(dataRootAtStart),
    stillSameDataRoot: () => praxiaStorage?.dataRoot === dataRootAtStart,
    log: (line) => process.stderr.write(line),
  });
  // Coffre ouvert, backend prêt : les clés des fournisseurs en ligne saisies avant sont versées à la base chiffrée.
  onlineProviderBackendServing = true;
  void onlineProviderIpc
    .flushStaged()
    .then((result) => {
      // SÉCURITÉ : identifiant du fournisseur et code d'erreur seulement, jamais la clé ni un extrait. Les échecs
      // restent en attente (« Réessayer » à l'écran Prêt et dans les réglages, ou prochain démarrage du backend).
      const line = flushFailureLogLine(result);
      if (line !== null) process.stderr.write(line);
    })
    .catch(() => {
      process.stderr.write("[online-provider] versement des clés en attente échoué ; nouvel essai au prochain démarrage du backend\n");
    });
  armIdleLock();
  void startPraxiaLinkHostGatewaysIfEnabled();
  // Auto-réparation : le modèle de chat choisi peut MANQUER du runtime local
  // (dossier de données supprimé/déplacé alors que licence et onboarding
  // restent acquis — vu en réel) ; sans re-pull, le premier message de
  // l'assistant échoue « model not found » alors que le footer affiche le
  // modèle. ensureInstalled est un no-op si le modèle est présent, et la
  // progression réutilise l'indicateur TopBar existant. Fire-and-forget :
  // ne bloque jamais le boot.
  void ensureSelectedChatModelPresent();
  // L'onboarding n'installe que le modèle de CHAT — bge-m3 (embedding) doit aussi
  // être présent, sinon la recherche vectorielle des pièces est morte (vecteurs
  // vides). Auto-réparé à chaque boot (idempotent, non bloquant).
  void ensureEmbeddingModelPresent();
  // Détecte une MAJ du pack juridique dès que les services sont prêts — c.-à-d. à
  // CHAQUE démarrage (le boot affiche d'abord l'écran verrouillé, les services ne
  // démarrent qu'au déverrouillage) ET à chaque re-déverrouillage. On réinitialise
  // le budget puis on lance le check : sans ça, le check des 30 s tombait pendant
  // que la session était verrouillée (manager null) et l'utilisateur ne voyait la
  // MAJ qu'au prochain tick 6h. Fire-and-forget : ne bloque jamais le boot.
  lastLegalCheckMs = null;
  void checkLegalPackUpdate(Date.now());
  return { ready: true };
}

/**
 * Vérifie que le modèle de chat CHOISI (persisté) existe dans l'Ollama local,
 * et le retélécharge sinon.
 */
async function ensureSelectedChatModelPresent(): Promise<void> {
  try {
    // Aucun choix persisté = premier onboarding en cours : c'est le wizard qui
    // installe le modèle CHOISI par l'utilisateur. Lancer la reco RAM ici en
    // parallèle provoquait un DOUBLE téléchargement (~10 Go au lieu de 4) et
    // un indicateur qui alternait entre les deux modèles — vu en réel.
    // Mode en ligne (OpenRouter) actif : aucun pull du modèle de chat local.
    const result = await ensureChatModelAtBoot({
      env: process.env,
      selectedModelId: readSelectedChatModel(app.getPath("userData")),
      fetchEffectiveMode: () => fetchEffectiveChatMode({ port: backendPort, bridgeToken: praxiaBridgeToken }),
      install: (desiredId) =>
        installPraxiaModelOnce(
          desiredId === selectedPraxiaModel.id
            ? selectedPraxiaModel
            : (findInstallableModel(desiredId) ?? selectedPraxiaModel),
        ),
    });
    if (result === "skipped-online") {
      process.stderr.write("[model] mode en ligne : pas de vérification du modèle de chat local\n");
    } else if (result === "skipped-env" || result === "skipped-unknown") {
      process.stderr.write(`[model] modèle de chat local non vérifié au boot (${result})\n`);
    }
  } catch (err) {
    // Échec (réseau, disque) loggé sans bloquer le boot : l'utilisateur peut
    // toujours réinstaller depuis Réglages › Modèle IA.
    process.stderr.write(
      `[model] vérification du modèle au boot: ${err instanceof Error ? err.message : String(err)}\n`,
    );
  }
}

let embeddingInstallInFlight: Promise<void> | null = null;
/**
 * Installe le modèle d'EMBEDDING (bge-m3) requis par le backend pour la recherche
 * vectorielle des pièces. L'onboarding n'installe que le modèle de CHAT → sans ça,
 * bge-m3 manque, les embeddings échouent (404) et les vecteurs restent vides.
 * Dédié : ne touche PAS chat-model.json ni l'allowlist chat (qui rejetterait
 * bge-m3). Idempotent (skip si présent via listInstalled), non bloquant,
 * single-flight. Appelé au boot → auto-répare tout install existant ou neuf.
 */
function ensureEmbeddingModelPresent(): Promise<void> {
  if (embeddingInstallInFlight) return embeddingInstallInFlight;
  embeddingInstallInFlight = (async () => {
    const installer = new OllamaModelInstaller({ baseUrl: ollamaBaseUrl });
    const options: {
      onProgress: (progress: OllamaPullProgress) => void;
      modelsDir?: string;
      requiredFreeBytes: number;
    } = {
      onProgress: (progress) =>
        mainWindow?.webContents.send("praxia:model-install-progress", {
          model: PRAXIA_EMBED_MODEL,
          ...progress,
        }),
      requiredFreeBytes: embedModelRequiredFreeBytes(), // bge-m3 ≈ 1,2 Go + marge
    };
    if (praxiaStorage !== null) options.modelsDir = praxiaStorage.ollamaModelsDir;
    await installer.ensureInstalled(PRAXIA_EMBED_MODEL, options);
  })()
    .catch((err) => {
      process.stderr.write(
        `[embed] installation de ${PRAXIA_EMBED_MODEL} au boot: ${err instanceof Error ? err.message : String(err)}\n`,
      );
    })
    .finally(() => {
      embeddingInstallInFlight = null;
    });
  return embeddingInstallInFlight;
}

/** Délai d'inactivité courant (depuis les préférences de sécurité), en ms. */
function currentIdleLockMs(): number {
  return loadSecuritySettings(app.getPath("userData")).idleLockMinutes * 60 * 1000;
}

/**
 * Verrouillage auto après inactivité : coupe le backend et vide la clé de la
 * mémoire. Le déverrouillage relance le flux complet (Touch ID compris) via
 * startLocalServices(). L'activité renderer est remontée par IPC. Le délai est
 * réglable dans Réglages › Sécurité (défaut 15 min).
 */
function armIdleLock(): void {
  // Opt-in : si le verrouillage auto est désactivé (défaut), on s'assure
  // qu'aucun timer ne tourne et on ne fait rien.
  if (!loadSecuritySettings(app.getPath("userData")).autoLockEnabled) {
    idleLock?.stop();
    idleLock = null;
    return;
  }
  if (idleLock !== null) {
    idleLock.start();
    return;
  }
  idleLock = new IdleLock({
    idleMs: currentIdleLockMs(),
    onLock: () => {
      lockNow();
    },
  });
  idleLock.start();
}

/** Recrée le verrou d'inactivité avec le délai à jour (après changement de réglage). */
function rearmIdleLock(): void {
  idleLock?.stop();
  idleLock = null;
  armIdleLock();
}

/** Session Praxia Link déverrouillée : coffre hôte/autonome déchiffré, ou poste client passé Touch ID + ping hôte. */
function isPraxiaLinkUnlocked(): boolean {
  const config = loadLinkConfig(app.getPath("userData"));
  if (isPraxiaLinkClientMode(config)) return !praxiaLinkClientLocked;
  return praxiaDbKeyHex !== null;
}

function lockNow(): void {
  const linkConfig = loadLinkConfig(app.getPath("userData"));
  if (isPraxiaLinkHostMode(linkConfig)) {
    void stopHostGateways(linkConfig).catch(() => {});
  }
  if (isPraxiaLinkClientMode(linkConfig)) {
    praxiaLinkClientLocked = true;
  }
  stopBackend();
  // Drop la clé de la mémoire : un re-unlock devra repasser par Touch ID.
  praxiaDbKeyHex = null;
  praxiaDbSalt = null;
  mainWindow?.webContents.send("praxia:locked");
}

/** Démarre les gateways hôte Praxia Link (LAN/Tailscale) si ce poste est hôte et activé. */
async function startPraxiaLinkHostGatewaysIfEnabled(): Promise<void> {
  const configDir = app.getPath("userData");
  const linkConfig = loadLinkConfig(configDir);
  if (!isPraxiaLinkHostMode(linkConfig)) return;
  const refusal = devProfileRefusal(devTrialMode !== null, "praxia-link-host", devTrialMode ?? "profile");
  if (refusal !== null) {
    process.stderr.write(`[praxia-link] ${refusal}\n`);
    return;
  }
  try {
    const gateways = await startHostGateways(linkConfig, backendPort, configDir);
    if (gateways.spkiPin) persistHostLanPin(configDir, linkConfig, gateways.spkiPin);
  } catch (err) {
    process.stderr.write(
      `[praxia-link] démarrage des gateways hôte: ${err instanceof Error ? err.message : String(err)}\n`,
    );
  }
}

async function unlockAndRestartServices(): Promise<{ ready: true }> {
  const linkConfig = loadLinkConfig(app.getPath("userData"));
  if (isPraxiaLinkClientMode(linkConfig)) {
    refuseInDevProfile("praxia-link-client");
    await startClientSession({
      config: linkConfig,
      requireTouchId: () => requireTouchId("Déverrouiller Praxia"),
    });
    praxiaLinkClientLocked = false;
    armIdleLock();
    return { ready: true };
  }
  if (backendProcess !== null) return { ready: true };
  return startLocalServices();
}

// ---- Ollama lifecycle ---------------------------------------------------
//
// Le binaire Ollama est résolu depuis les resources bundlées. S'il est absent
// ou non healthy, l'app ne s'ouvre pas : Plan 32 exige un Ollama embarqué réel.
// Voir docs/superpowers/plans/2026-05-18-praxia-32-ollama-bundle.md.
function startOllama(): Promise<void> {
  // Sérialise : un seul démarrage à la fois, les appelants concurrents partagent
  // le même résultat (cf. ollamaStartInFlight). Empêche deux `ollama serve` de
  // naître d'un double unlock.
  if (ollamaStartInFlight !== null) return ollamaStartInFlight;
  ollamaStartInFlight = startOllamaImpl().finally(() => {
    ollamaStartInFlight = null;
  });
  return ollamaStartInFlight;
}

async function startOllamaImpl(): Promise<void> {
  // En production, Electron expose les extraResources sous process.resourcesPath.
  // En dev, on cherche directement le dossier resources/ du package desktop.
  const resourcesRoot = app.isPackaged
    ? process.resourcesPath
    : path.resolve(__dirname, "..", "resources");

  const binaryPath = resolveOllamaBinary({
    platform: process.platform,
    arch: process.arch,
    resourcesPath: resourcesRoot,
  });
  if (praxiaStorage === null) {
    throw new Error("Stockage Praxia non initialisé");
  }

  // Idempotence anti-fuite : si un `ollama serve` d'une tentative précédente
  // tourne encore (ex. unlock qui a démarré Ollama puis échoué côté backend →
  // backend relancé mais Ollama jamais stoppé), on l'arrête AVANT d'en spawn un
  // nouveau. Sinon resolveEmbeddedOllamaPort le voit occuper 11434 et part sur
  // 11435/36/37, run après run, jusqu'à « Aucun port local disponible ».
  await stopOllama();

  // Avant de chercher un port libre : balayer les Ollama embarqués ORPHELINS
  // (PPID 1, même binaire) laissés par un crash/force-quit précédent — le
  // `before-quit` qui arrête Ollama ne s'exécute pas sur un SIGKILL. Sans ce
  // balayage, ils s'empilent run après run et finissent par occuper
  // 11434-11437 → « Aucun port local disponible ». Ne touche jamais l'Ollama
  // système/externe de l'utilisateur (chemin binaire différent).
  const reaped = await reapOrphanedEmbeddedOllama(binaryPath);
  if (reaped.length > 0) {
    process.stdout.write(
      `[ollama] reaped ${reaped.length} orphaned embedded process(es): ${reaped.join(", ")}\n`,
    );
    // Laisse le noyau libérer les sockets LISTEN avant de sonder les ports.
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  const port = await resolveEmbeddedOllamaPort();

  // Contexte Ollama : override utilisateur (Réglages › Modèle IA) sinon reco RAM.
  // SÉCURITÉ DE DÉMARRAGE : si l'override fait échouer le démarrage (trop grand pour
  // la RAM du moment), on le PURGE et on retombe sur la reco RAM — l'app DOIT toujours
  // s'ouvrir, jamais bloquée par un réglage persisté (le boot n'a pas l'auto-revert du
  // chemin runtime). La reco RAM, conservatrice, a toujours démarré.
  if (await tryStartOllama(binaryPath, port, effectiveContextLength())) return;

  if (readContextLengthOverride(app.getPath("userData")) !== null) {
    clearContextLengthOverride(app.getPath("userData"));
    process.stdout.write("[ollama] override de contexte refusé au démarrage → reco RAM rétablie\n");
    if (await tryStartOllama(binaryPath, port, effectiveContextLength())) return;
  }
  throw new Error(`Ollama healthcheck failed on http://127.0.0.1:${port}/api/version`);
}

/**
 * Démarre Ollama avec un `contextLength` donné ; renvoie `true` si healthy, sinon
 * arrête le process et renvoie `false` (laisse l'appelant tenter un repli). Met à jour
 * `currentContextLength`/`ollamaBaseUrl` uniquement en cas de succès.
 */
async function tryStartOllama(binaryPath: string, port: number, contextLength: number): Promise<boolean> {
  if (praxiaStorage === null) throw new Error("Stockage Praxia non initialisé");
  currentContextLength = contextLength;
  ollamaManager = new OllamaManager({
    binaryPath,
    port,
    contextLength,
    homeDir: praxiaStorage.ollamaHomeDir,
    modelsDir: praxiaStorage.ollamaModelsDir,
    healthcheckTimeoutMs: 10000,
  });
  try {
    await ollamaManager.start();
  } catch (err) {
    // Échec de spawn : ne pas laisser un manager à moitié démarré (process orphelin,
    // port occupé) — on nettoie puis on laisse l'appelant gérer l'erreur.
    await ollamaManager.stop().catch(() => undefined);
    ollamaManager = null;
    throw err;
  }
  if (!(await waitForOllama(ollamaManager, 45_000))) {
    await ollamaManager.stop();
    ollamaManager = null;
    return false;
  }
  ollamaBaseUrl = `http://127.0.0.1:${port}`;
  process.stdout.write(`[ollama] started (${binaryPath}) on 127.0.0.1:${port} (ctx ${contextLength})\n`);
  return true;
}

async function stopOllama(): Promise<void> {
  if (ollamaManager !== null) {
    await ollamaManager.stop();
    ollamaManager = null;
  }
}

/** Instantané RAM/swap courant (unités octets) pour l'advisor de performance. */
function currentMemorySnapshot(): MemorySnapshot {
  const mem = process.getSystemMemoryInfo();
  return {
    totalBytes: os.totalmem(),
    freeBytes: mem.free * 1024,
    swapUsedBytes: (mem.swapTotal - mem.swapFree) * 1024,
    swapTotalBytes: mem.swapTotal * 1024,
  };
}

/** num_ctx effectif = override utilisateur s'il existe, sinon reco RAM, borné. */
function effectiveContextLength(): number {
  const override = readContextLengthOverride(app.getPath("userData"));
  const base = override ?? pickContextLength(currentMemorySnapshot());
  return clampContextLength(base, CONTEXT_FLOOR, CONTEXT_ABSOLUTE_MAX);
}

/**
 * Applique un nouveau num_ctx : persiste l'override puis RELANCE Ollama (le contexte
 * est figé au spawn). La **sécurité** vit dans `startOllama` (auto-réparant) : si la
 * valeur demandée empêche le démarrage, l'override est purgé et la reco RAM rétablie —
 * jamais d'app sans moteur. On relit l'override pour savoir s'il a été refusé (`reverted`).
 */
async function setContextLengthAndRestart(requested: number): Promise<{ contextLength: number; reverted: boolean }> {
  const userData = app.getPath("userData");
  saveContextLengthOverride(userData, clampContextLength(requested, CONTEXT_FLOOR, CONTEXT_ABSOLUTE_MAX));
  await stopOllama();
  await startOllama();
  void emitPerformanceState();
  // startOllama purge l'override si la valeur a été refusée au démarrage → reverted.
  const reverted = readContextLengthOverride(userData) === null;
  return { contextLength: currentContextLength, reverted };
}

async function waitForOllama(manager: OllamaManager, timeoutMs = 10_000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start <= timeoutMs) {
    if (manager.getStatus() !== "running") return false;
    if (await manager.healthcheck()) return true;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return false;
}

// Page d'attente statique (sans script — CSP/sécurité) affichée immédiatement
// pendant que les services locaux démarrent. Le vrai renderer React n'est chargé
// qu'après que le backend est prêt (cf. loadRendererApp).
const SPLASH_HTML = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<title>Praxia</title>
<style>
  html, body { margin: 0; height: 100%; }
  body {
    background: #f7f5ef;
    color: #2a2a28;
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 20px;
  }
  .spinner {
    width: 28px;
    height: 28px;
    border: 3px solid rgba(42, 42, 40, 0.18);
    border-top-color: #2a2a28;
    border-radius: 50%;
    animation: praxia-spin 0.8s linear infinite;
  }
  .label { font-size: 15px; letter-spacing: 0.01em; }
  .logo { width: 48px; height: 48px; display: block; }
  @keyframes praxia-spin { to { transform: rotate(360deg); } }
</style>
</head>
<body>
  <!-- Symbole de la charte (logo-noir.svg) : carré arrondi, ¶ évidé, à l'encre du texte. Cf. DESIGN.md « Logo ». -->
  <svg class="logo" viewBox="0 0 32 32" fill="currentColor" role="img" aria-label="Praxia"><path fill-rule="evenodd" d="M7 0H25A7 7 0 0 1 32 7V25A7 7 0 0 1 25 32H7A7 7 0 0 1 0 25V7A7 7 0 0 1 7 0ZM14 6H23V26H20V9H17V26H14V16A5 5 0 0 1 14 6Z"/></svg>
  <div class="spinner"></div>
  <div class="label">Démarrage de Praxia…</div>
</body>
</html>`;

function createWindow(): void {
  const preloadPath = path.join(__dirname, "preload.js");
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: "#f7f5ef",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 16, y: 16 },
    title: devProfileWindowTitle(devTrialMode !== null, "Praxia", devTrialMode ?? "profile"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: isDev,
      preload: preloadPath,
    },
  });

  // Affiche immédiatement une page d'attente légère. Le vrai renderer est chargé
  // ensuite par loadRendererApp(), une fois les services locaux prêts.
  // Profil d'essai : signalé en permanence (bandeau sur chaque page chargée + titre de fenêtre préfixé).
  if (devTrialMode !== null) {
    const mode = devTrialMode;
    mainWindow.on("page-title-updated", (event, title) => {
      event.preventDefault();
      mainWindow?.setTitle(devProfileWindowTitle(true, title, mode));
    });
    mainWindow.webContents.on("did-finish-load", () => {
      // Origine « user » + !important : une feuille de la page ne peut ni le masquer ni le recouvrir.
      void mainWindow?.webContents.insertCSS(devTrialBannerCss(mode), { cssOrigin: "user" }).catch(() => undefined);
    });
  }

  void mainWindow.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(SPLASH_HTML));

  // Raccourci Cmd+Option+I (Mac) / Ctrl+Shift+I (autres) pour ouvrir DevTools.
  // Le menu Electron standard l'inclut déjà via View > Toggle Developer Tools,
  // mais on l'expose ici en cas où le menu serait remplacé.
  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (!isDev) return; // pas de raccourci DevTools en release
    const meta = input.meta || input.control;
    if (meta && (input.alt || input.shift) && input.key.toLowerCase() === "i") {
      mainWindow?.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  // En dev, ouvrir DevTools auto pour faciliter le debug.
  if (isDev) {
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }

  const RENDERER_CRASH_PAGE_URL = `data:text/html;charset=utf-8,${encodeURIComponent(
    "<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\"><title>Praxia</title></head>" +
      "<body style=\"font-family:system-ui,sans-serif;padding:3rem\"><h1>Praxia a rencontré un problème</h1>" +
      "<p>L'affichage s'est arrêté plusieurs fois de suite. Fermez puis relancez Praxia.</p></body></html>",
  )}`;
  let rendererReloadTimes: number[] = [];
  // Renderer mort (crash V8, OOM, kill externe) : recharger plutôt que laisser
  // une fenêtre blanche définitive. 'clean-exit' = navigation/fermeture normale.
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    process.stderr.write(`[renderer] gone: ${details.reason} (exit ${String(details.exitCode)})\n`);
    if (details.reason === "clean-exit") return;
    // Max 3 reloads / 60 s : au-delà, le renderer crashe en boucle → page d'erreur
    // statique au lieu d'une fenêtre qui clignote indéfiniment.
    const now = Date.now();
    rendererReloadTimes = rendererReloadTimes.filter((t) => now - t < 60_000);
    if (rendererReloadTimes.length >= 3) {
      void mainWindow?.loadURL(RENDERER_CRASH_PAGE_URL);
      return;
    }
    rendererReloadTimes.push(now);
    mainWindow?.webContents.reload();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// Charge le vrai renderer React (Vite dev server ou build packagé). Appelé une
// fois que startLocalServices() a réussi (ou directement en l'absence de stockage
// pour l'onboarding). loadURL est programmatique : il n'émet pas `will-navigate`,
// donc la garde de navigation globale ne bloque pas ce chargement.
function loadRendererApp(): void {
  const url = isDev ? "http://localhost:5173" : APP_INDEX_URL;
  void mainWindow?.loadURL(url);
}

// ---- IPC handlers : pont preload → Node ---------------------

secureIpc.handle("praxia:notify-native", (event, payload: { title?: unknown; body?: unknown }) => {
  const title = typeof payload?.title === "string" ? payload.title.slice(0, 200) : "";
  const body = typeof payload?.body === "string" ? payload.body.slice(0, 500) : "";
  if (!title) return { ok: false };
  // Main-process Notification is NOT gated by session.setPermissionRequestHandler
  // (that only governs renderer web permissions). The deny-all stays intact.
  if (!Notification.isSupported()) return { ok: false };
  const n = new Notification({ title, body, silent: false });
  n.on("click", () => { mainWindow?.show(); mainWindow?.focus(); });
  n.show();
  return { ok: true };
});

secureIpc.handle("praxia:system-info", (_event) => {
  const cpus = os.cpus();
  const first = cpus[0];
  return {
    platform: process.platform,
    arch: process.arch,
    cpuModel: first ? first.model.trim() : "Inconnu",
    cpuCores: cpus.length,
    totalMemGb: Math.round((os.totalmem() / 1024 / 1024 / 1024) * 10) / 10,
    osRelease: os.release(),
    hostname: os.hostname(),
  };
});

secureIpc.handle("praxia:model-info", (_event) => {
  return selectedPraxiaModel;
});

// Détail perf temps réel pour le panneau santé (courbe RAM + apps gourmandes).
// Polled par le renderer (~2 s) UNIQUEMENT quand le panneau est ouvert ; l'énum
// `ps` est best-effort et exclut notre propre app. `usedBytes` = RAM totale −
// libre (réel, pour la courbe).
secureIpc.handle("praxia:perf:detail", async (_event) => {
  const mem = process.getSystemMemoryInfo();
  const totalBytes = os.totalmem();
  const freeBytes = mem.free * 1024;
  const ownApp = extractAppName(process.execPath) ?? "";
  const topApps = await listTopApps([ownApp, "Praxia", "Electron"], 5);
  return {
    usedBytes: Math.max(0, totalBytes - freeBytes),
    totalBytes,
    swapUsedBytes: Math.max(0, (mem.swapTotal - mem.swapFree) * 1024),
    topApps,
  };
});

// Ferme une app tierce (Apple Event « quit », gracieux) APRÈS confirmation native.
// `name` validé (anti-injection) ; le dialogue est le vrai garde-fou contre la
// perte de travail. Retourne {ok:false,cancelled:true} si l'utilisateur annule.
secureIpc.handle("praxia:perf:quit-app", async (event, name: unknown) => {
  if (!isSafeAppName(name) || mainWindow === null) return { ok: false };
  // N'autorise QUE la fermeture d'une app réellement vue par l'énumération
  // courante (ferme le vecteur « nom arbitraire » : on ne peut pas quitter une
  // app que le panneau n'a pas listée).
  const ownApp = extractAppName(process.execPath) ?? "";
  const running = await listTopApps([ownApp, "Praxia", "Electron"], 20);
  if (!running.some((a) => a.name === name)) return { ok: false };
  if (mainWindow === null) return { ok: false };
  const choice = await dialog.showMessageBox(mainWindow, {
    type: "warning",
    buttons: [`Quitter « ${name} »`, "Annuler"],
    defaultId: 1,
    cancelId: 1,
    message: `Quitter « ${name} » ?`,
    detail: "Les modifications non enregistrées dans cette application pourraient être perdues.",
  });
  if (choice.response !== 0) return { ok: false, cancelled: true };
  return quitAppByName(name);
});

// Cache à TTL court : le scan disque récursif synchrone (Go de modèles) bloque
// le process principal plusieurs secondes ; l'IPC ci-dessous est appelé à
// répétition. Le cache renvoie la dernière mesure dans la fenêtre TTL et ne
// recalcule qu'après expiration — forme de retour identique.
const storageUsageCached = createStorageUsageCache({ ttlMs: 30_000 });

secureIpc.handle("praxia:storage-info", (_event) => {
  // Espace RÉELLEMENT occupé sur disque (best-effort) quand le stockage est
  // configuré. null sinon — on n'invente pas de chiffres.
  const usage = praxiaStorage ? storageUsageCached(praxiaStorage) : null;
  // Modèle de chat EFFECTIF (choix persisté > reco RAM) pour que le footer
  // affiche le vrai modèle en service, jamais le défaut codé en dur.
  const selectedChatModelId = readSelectedChatModel(app.getPath("userData"));
  const effectiveModel =
    selectedChatModelId === null
      ? selectedPraxiaModel
      : selectedChatModelId === selectedPraxiaModel.id
        ? selectedPraxiaModel
        : (findInstallableModel(selectedChatModelId) ?? selectedPraxiaModel);
  return buildStorageInfo({
    dataRoot: praxiaStorage?.dataRoot ?? null,
    totalMemBytes: os.totalmem(),
    chatModel: { id: effectiveModel.id, name: effectiveModel.name, sizeLabel: effectiveModel.sizeLabel },
    contextLength: currentContextLength,
    requiredBytes: estimatedInitialStorageBytes(),
    usage: usage ? { totalBytes: usage.totalBytes, modelsBytes: usage.modelsBytes, dataBytes: usage.dataBytes } : null,
  });
});

secureIpc.handle("praxia:legal-knowledge-status", async (_event) => {
  return getLegalKnowledgeStatus();
});

secureIpc.handle("praxia:set-legal-jurisdiction", async (event, jurisdictionId: unknown) => {
  return setLegalJurisdiction(jurisdictionId);
});

secureIpc.handle("praxia:install-legal-knowledge", async (_event) => {
  return installSelectedLegalKnowledge();
});

secureIpc.handle("praxia:local-legal-pack-removal-status", async (_event) => localLegalPackRemovalStatus());

// Sans argument : le renderer ne choisit ni le chemin ni la juridiction.
secureIpc.handle("praxia:remove-local-legal-pack", async (_event) => removeLocalLegalPack());

secureIpc.handle("praxia:check-legal-knowledge-update", async (_event) => {
  return checkLegalKnowledgeUpdate();
});

secureIpc.handle("praxia:check-app-update", async (_event) => {
  if (appUpdatesDisabled) return;
  await checkForAppUpdate();
});
secureIpc.handle("praxia:install-app-update", (_event) => {
  if (appUpdatesDisabled) return;
  installDownloadedAppUpdate();
});

// Historique des nouveautés de l'app : le main interroge le portail (le renderer
// n'a pas le droit de fetch l'URL externe — CSP). Fail-safe : toute erreur /
// hors-ligne / non-200 → liste vide (jamais d'exception, jamais de crash).
secureIpc.handle("praxia:get-release-notes", async (_event) => {
  if (probeDir !== null) return { releases: [] }; // mode sonde : aucun réseau sortant
  const portalUrl = resolvePortalUrl();
  try {
    const res = await fetch(`${portalUrl}/api/releases`);
    if (!res.ok) return { releases: [] };
    const body = (await res.json()) as { releases?: unknown };
    return { releases: Array.isArray(body.releases) ? body.releases : [] };
  } catch {
    return { releases: [] };
  }
});

// État du serveur juridique en ligne (ADR-033) pour le panneau « Bibliothèque juridique » :
// le renderer ne peut pas joindre l'hôte externe (CSP). `/health` est public : aucun jeton.
secureIpc.handle("praxia:legal-api-health", async (_event) =>
  fetchLegalApiHealth({ url: probeDir !== null ? null : legalApiHealthUrl(endpointEnv()) }), // sonde : « désactivé », aucun réseau
);

secureIpc.handle("praxia:legal-release-notes", async (event, version: unknown) => {
  if (probeDir !== null) return null; // mode sonde : aucun réseau sortant
  if (typeof version !== "string" || version.length === 0) return null;
  const jurisdictionId = currentLegalSettings().selectedJurisdictionId;
  if (jurisdictionId === null) return null;
  if (!legalPackStillUsed(jurisdictionId)) return null;
  return fetchReleaseNotes(jurisdictionId, version);
});

secureIpc.handle("praxia:get-notify-preference", async (_event) => {
  return { notifyOnLibraryUpdate: currentLegalSettings().notifyOnLibraryUpdate };
});

secureIpc.handle("praxia:set-notify-preference", async (event, enabled: unknown) => {
  praxiaLegalSettings = saveNotifyPreference(app.getPath("userData"), enabled === true);
  return { notifyOnLibraryUpdate: praxiaLegalSettings.notifyOnLibraryUpdate };
});

secureIpc.handle("praxia:dismiss-library-banner", async (event, version: unknown) => {
  if (typeof version === "string" && version.length > 0) {
    praxiaLegalSettings = saveDismissedBannerVersion(app.getPath("userData"), version);
  }
  return { ok: true as const };
});

secureIpc.handle("praxia:choose-storage", async (event, request: unknown) => {
  const focused = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
  return chooseStorageConfig(focused, parseStorageChoiceRequest(request));
});

// Accueil terminé : base présente dans le dossier configuré (storage.json validé au démarrage) ET charte finalisée
// (charter-acceptance.json lu ici, jamais un drapeau du renderer). Le mode essai verrouille l'emplacement.
secureIpc.handle("praxia:onboarding-state", async (_event) =>
  buildOnboardingState({
    dataRoot: praxiaStorage?.dataRoot ?? null,
    trialMode: devTrialMode !== null,
    charter: await charterFiles().readFile(),
    keyExists: await hasExistingKey(app.getPath("userData")),
    restoreUnverified: await isRestoreUnverified(app.getPath("userData")),
  }),
);

// Base présente sans clé sur ce Mac : restauration par la phrase de récupération (jamais une clé neuve, cf.
// resolveBootKey). Charte finalisée : les services démarrent aussitôt, ce qui prouve la phrase ; si la base ne s'ouvre
// pas, la clé restaurée est retirée et l'écran reste proposé. SÉCURITÉ : la phrase n'est jamais journalisée.
registerRestorePhraseIpc(secureIpc, {
  needed: async () => {
    const dir = app.getPath("userData");
    return isDatabaseInitialized(praxiaStorage?.dataRoot ?? null) && (!(await hasExistingKey(dir)) || (await isRestoreUnverified(dir)));
  },
  isValid: (mnemonic) => isValidMnemonic(mnemonic),
  restore: (mnemonic) => restoreAndStart(mnemonic, localRestoreDeps()),
});

/** Dépendances réelles de la restauration et du démarrage par l'accueil (cf. restore-flow.ts). */
function localRestoreDeps(): RestoreFlowDeps {
  const dir = app.getPath("userData");
  return {
    stopServices: async () => {
      await stopBackendAndWait();
      praxiaDbKeyHex = null;
      praxiaDbSalt = null;
    },
    restoreKey: async (mnemonic) => {
      await restoreFromMnemonic({ dir, provider: new ElectronAuthOsProvider(), mnemonic, dataRoot: praxiaStorage?.dataRoot ?? null });
    },
    startAllowed: () => charterStartGate.startAllowed(),
    startServices: () => startLocalServices(),
    isRestoreUnverified: () => isRestoreUnverified(dir),
    forgetUnverified: () => forgetUnverifiedRestore(dir),
    log: (line) => process.stderr.write(line),
  };
}

// Canal de l'ACCUEIL (seul appelant : OnboardingWizard) : il a besoin des services avant la charte. C'est le seul
// endroit qui pose le drapeau de la garde ; le démarrage automatique et le déverrouillage ne passent pas par ici.
secureIpc.handle("praxia:start-local-services", async (_event) => {
  charterStartGate.allowForOnboarding();
  // Base présente sans clé, ou clé restaurée que la base refuse : code `restore_required` (la porte de l'accueil
  // propose la restauration par la phrase). Tout autre échec remonte, la clé reste (« Réessayer »).
  return startForOnboarding({ ...localRestoreDeps(), startServices: () => startLocalServices() });
});

// Enregistre la phrase de récupération dans un fichier choisi par l'utilisateur
// (clé USB, dossier chiffré…). SÉCURITÉ : fichier secret → droits owner-only
// (0o600), contenu JAMAIS journalisé (stdout/fichier/crash-report).
secureIpc.handle("praxia:save-recovery-phrase", async (event, content: unknown) => {
  if (typeof content !== "string" || content.length === 0) return { saved: false as const };
  const focused = BrowserWindow.getFocusedWindow();
  const options = {
    title: "Enregistrer la phrase de récupération",
    defaultPath: "praxia-phrase-recuperation.txt",
    buttonLabel: "Enregistrer",
  };
  const result = focused
    ? await dialog.showSaveDialog(focused, options)
    : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return { saved: false as const };
  writeFileSync(result.filePath, content, { mode: 0o600, encoding: "utf8" });
  try {
    chmodSync(result.filePath, 0o600);
  } catch {
    // best-effort (systèmes de fichiers sans permissions POSIX).
  }
  return { saved: true as const, path: result.filePath };
});

// Écran de récupération : la phrase BIP39 reste lisible tant qu'elle n'est pas confirmée (getPendingSetupMnemonic),
// seule la confirmation l'efface (ackSetupMnemonic). Copie et effacement du presse-papiers ici (module `clipboard`).
// SÉCURITÉ : ne jamais journaliser la phrase.
registerRecoveryPhraseIpc(secureIpc, {
  readPending: getPendingSetupMnemonic,
  status: () => recoveryPhraseStatus(app.getPath("userData")),
  confirm: ackSetupMnemonic,
  acknowledgeUnavailable: () => acknowledgeUnavailableRecoveryPhrase(app.getPath("userData")),
  clipboard: recoveryClipboard,
});

// Charte : acceptation horodatée (userData/charter-acceptance.json, mode 600) et copie PDF.
// La copie est imprimée depuis une fenêtre cachée, sans JavaScript, chargeant un HTML statique ; jamais affichée.
const charterFiles = () => createCharterFileStore(app.getPath("userData"));
registerCharterIpc(secureIpc, {
  readFile: () => charterFiles().readFile(),
  writeFile: (content) => charterFiles().writeFile(content),
  removeFile: () => charterFiles().removeFile(),
  // Fin de l'accueil : le drapeau « l'accueil a demandé les services » retombe.
  onFinalized: () => charterStartGate.onboardingFinished(),
  now: () => new Date(),
  savePdf: async ({ html, footerTemplate }) => {
    const printer = new BrowserWindow({
      show: false,
      webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    let pdf: Buffer;
    try {
      await printer.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      pdf = await printer.webContents.printToPDF({
        pageSize: "A4",
        printBackground: false,
        displayHeaderFooter: true,
        headerTemplate: "<span></span>",
        footerTemplate,
        margins: { top: 0.6, bottom: 0.7, left: 0.7, right: 0.7 },
      });
    } finally {
      printer.destroy();
    }
    const focused = BrowserWindow.getFocusedWindow();
    const options = { title: "Enregistrer la charte acceptée", defaultPath: "praxia-charte-acceptee.pdf", buttonLabel: "Enregistrer" };
    const result = focused ? await dialog.showSaveDialog(focused, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { saved: false };
    // Mode 600 même par-dessus un fichier existant ; jamais à travers un lien symbolique.
    await writePrivateFileNoFollow(result.filePath, pdf);
    return { saved: true, path: result.filePath };
  },
});

// Fournisseurs d'IA en ligne (Mistral, OpenRouter) : clé, test de clé, liste des modèles, cases d'accord, choix.
// SÉCURITÉ : clé jamais journalisée ni renvoyée au renderer ; avant le coffre elle reste dans la mémoire du principal.
const onlineProviderIpc = registerOnlineProviderIpc(secureIpc, {
  backend: () => (onlineProviderBackendServing && backendProcess !== null ? { port: backendPort, token: praxiaBridgeToken } : null),
  providerFetch: (url, init) => fetch(url, init),
  // Intention d'effacement hors du coffre (userData, mode 600), sans la clé ; relue au démarrage et par le backend.
  pendingClear: createPendingClearStore(app.getPath("userData")),
  // « Créer une clé » : URL de la fiche, revérifiée contre CREATE_KEY_HOSTS, puis règle commune des liens externes.
  openExternal: (url) => openExternalSafely(url, mainWindow),
});

// Re-déverrouillage après auto-lock : relance Touch ID + services. Touch ID refermé → { ready: false, canceled: true }.
secureIpc.handle("praxia:unlock", async (_event) => {
  // Charte non finalisée hors accueil : code `charter_required` (l'écran de verrouillage ramène à l'accueil).
  return unlessRestoreRequired(() => unlessCharterRequired(() => unlessTouchIdCanceled(unlockAndRestartServices)));
});

// Activité utilisateur (souris/clavier renderer) → repousse l'auto-lock.
secureIpc.on("praxia:user-activity", (_event) => {
  idleLock?.recordActivity();
});

secureIpc.handle("praxia:bridge-config", (_event) => {
  return {
    baseUrl: `http://127.0.0.1:${backendPort}`,
    token: praxiaBridgeToken,
  };
});

// Activation de licence : interroge le vrai portail. SÉCURITÉ : la clé n'est
// jamais journalisée et seule son empreinte est mise en cache (cf. license.ts).
secureIpc.handle("praxia:activate-license", async (event, key: unknown) => {
  refuseInProbe("l'activation de la licence");
  if (typeof key !== "string" || key.trim().length === 0) {
    return { valid: false, status: "invalid", offlineGrace: false, error: "invalid_request" };
  }
  const userData = app.getPath("userData");
  return activateLicense({
    dir: userData,
    portalUrl: resolvePortalUrl(),
    key: key.trim(),
    deviceId: getDeviceId(userData),
    now: Date.now(),
  });
});

secureIpc.handle("praxia:license-status", (_event) => {
  return readLicenseState({ dir: app.getPath("userData"), now: Date.now() });
});

// Connexion compte portail + activation de la licence du membre (onboarding
// step Compte). SÉCURITÉ : email/password/totpCode/licenseKey ne sont JAMAIS
// journalisés ni renvoyés au renderer — seul un code d'erreur lisible sort.
secureIpc.handle("praxia:login-activate-license", async (event, email: unknown, password: unknown, totpCode: unknown) => {
  refuseInProbe("la connexion au compte");
  if (typeof email !== "string" || email.trim().length === 0 || typeof password !== "string" || password.length === 0) {
    return { ok: false as const, error: "invalid_credentials" as const };
  }
  const portalUrl = resolvePortalUrl();
  const fetched = await loginAndFetchLicense({
    portalUrl,
    email: email.trim(),
    password,
    ...(typeof totpCode === "string" && totpCode.trim().length > 0 ? { totpCode: totpCode.trim() } : {}),
  });
  if (!fetched.ok) return { ok: false as const, error: fetched.error };
  // Même flux d'activation locale que `praxia:activate-license`.
  const userData = app.getPath("userData");
  const activation = await activateLicense({
    dir: userData,
    portalUrl,
    key: fetched.licenseKey,
    deviceId: getDeviceId(userData),
    now: Date.now(),
  });
  if (!activation.valid) {
    const error =
      activation.status === "seat_in_use"
        ? ("seat_in_use" as const)
        : activation.error === "offline"
          ? ("network" as const)
          : ("unknown" as const);
    return { ok: false as const, error };
  }
  const identity = readAccountIdentity({ dir: userData });
  return { ok: true as const, ...(identity?.email ? { cabinetName: identity.email } : {}) };
});

// Santé de l'emplacement de stockage (espace, cloud-sync, FileVault, volume
// externe). Checks fail-open exécutés dans le main (le renderer n'a pas accès
// au disque).
secureIpc.handle("praxia:storage-health", async (event, path: unknown) => {
  // Un code, jamais une phrase (spec #643 §3.3) : le renderer affiche la phrase fixe.
  if (typeof path !== "string" || path.trim().length === 0) return { ok: false, code: "unknown" } as const;
  // Anti-traversée : chemin absolu et confiné au dossier personnel uniquement.
  const checked = checkStorageHealthPath(path, app.getPath("home"));
  if (!checked.ok) {
    process.stderr.write("[storage] santé du stockage refusée : chemin hors du dossier personnel.\n");
    return checked;
  }
  return getStorageHealth(checked.path, app.getPath("home"));
});

// Identité du compte praxia.illith.com rattaché (email + siège), dérivée de la
// licence. Sert à pré-remplir le Profil et la Facturation. Jamais loggée.
secureIpc.handle("praxia:account-identity", (_event) => {
  return readAccountIdentity({ dir: app.getPath("userData") });
});

// État de sécurité : disponibilité biométrie + délai de verrouillage auto.
secureIpc.handle("praxia:security-state", (_event) => {
  const biometricAvailable =
    process.platform === "darwin" && systemPreferences.canPromptTouchID();
  const { autoLockEnabled, idleLockMinutes } = loadSecuritySettings(app.getPath("userData"));
  return {
    biometricAvailable,
    autoLockEnabled,
    idleLockMinutes,
    defaultIdleLockMinutes: DEFAULT_IDLE_LOCK_MINUTES,
  };
});

// Change le délai de verrouillage auto (minutes) et ré-arme le verrou.
secureIpc.handle("praxia:set-idle-lock", (event, minutes: unknown) => {
  const value = clampIdleLockMinutes(typeof minutes === "number" ? minutes : Number(minutes));
  const saved = saveIdleLockMinutes(app.getPath("userData"), value);
  rearmIdleLock();
  return { idleLockMinutes: saved.idleLockMinutes };
});

// Active/désactive le verrouillage auto (opt-in) et ré-arme (ou désarme) le verrou.
secureIpc.handle("praxia:set-auto-lock-enabled", (_event, enabled: unknown) => {
  const saved = saveAutoLockEnabled(app.getPath("userData"), Boolean(enabled));
  rearmIdleLock();
  return { autoLockEnabled: saved.autoLockEnabled };
});

// Taille de contexte (num_ctx) : bornes pour le curseur de Réglages › Modèle IA.
secureIpc.handle("praxia:context-length-state", (_event) => {
  const snap = currentMemorySnapshot();
  return {
    contextLength: currentContextLength,
    recommended: pickContextLength(snap),
    maxSafe: maxSafeContextLength(snap),
    floor: CONTEXT_FLOOR,
    absoluteMax: CONTEXT_ABSOLUTE_MAX,
  };
});

// Changer le num_ctx = relancer Ollama (contexte figé au spawn). Auto-revert si KO.
secureIpc.handle("praxia:set-context-length", async (event, value: unknown) => {
  const requested = typeof value === "number" ? value : Number(value);
  const result = await setContextLengthAndRestart(requested);
  return result;
});

// Consentement LLM cloud souverain : préférence locale + éligibilité premium.
secureIpc.handle("praxia:premium-llm-state", (_event) => {
  const dir = app.getPath("userData");
  const consent = loadPremiumLlmSettings(dir).cloudLlmConsent;
  const tier = readLicenseState({ dir, now: Date.now() }).tier;
  return { consent, premium: tier === "premium" };
});

// Met à jour le consentement LLM cloud (coercé en booléen) et le relit.
secureIpc.handle("praxia:set-premium-llm-consent", (event, consent: unknown) => {
  const dir = app.getPath("userData");
  saveCloudLlmConsent(consent === true, dir);
  const tier = readLicenseState({ dir, now: Date.now() }).tier;
  return { consent: loadPremiumLlmSettings(dir).cloudLlmConsent, premium: tier === "premium" };
});

// Connecteurs MCP curés (ADR-020). On NE renvoie JAMAIS command/args/env au renderer :
// uniquement id/label/description + la liste des ids activés. Le renderer ne peut que
// cocher/décocher des ids curés — jamais spécifier un chemin/commande.
secureIpc.handle("praxia:mcp-get-settings", (_event) => {
  const connectors = curatedConnectors({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appRoot: __dirname,
  });
  const { enabled } = loadMcpSettings(app.getPath("userData"));
  const knownIds = new Set(connectors.map((c) => c.id));
  return {
    connectors: connectors.map((c) => ({ id: c.id, label: c.label, description: c.description })),
    enabled: enabled.filter((id) => knownIds.has(id)),
  };
});

// Met à jour les connecteurs activés. SÉCURITÉ (frontière ADR-020) : chaque id reçu
// est validé contre la liste curée EN MAIN — tout id inconnu est rejeté. On relit
// l'état épuré ensuite. Prend effet au prochain démarrage du backend (injection au boot).
secureIpc.handle("praxia:mcp-set-settings", (event, input: unknown) => {
  const connectors = curatedConnectors({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appRoot: __dirname,
  });
  const knownIds = new Set(connectors.map((c) => c.id));
  const requested =
    input && typeof input === "object" && Array.isArray((input as { enabled?: unknown }).enabled)
      ? ((input as { enabled: unknown[] }).enabled.filter((id): id is string => typeof id === "string"))
      : [];
  const enabled = [...new Set(requested.filter((id) => knownIds.has(id)))];
  const dir = app.getPath("userData");
  saveMcpSettings(dir, { version: 1, enabled });
  return {
    connectors: connectors.map((c) => ({ id: c.id, label: c.label, description: c.description })),
    enabled: loadMcpSettings(dir).enabled.filter((id) => knownIds.has(id)),
  };
});

registerMcpExternalAccessIpc(secureIpc, {
  getConfigDir: () => app.getPath("userData"),
  getBackendPort: () => backendPort,
  isUnlocked: () => praxiaDbKeyHex !== null,
  getDataDir: () => praxiaStorage?.dataRoot ?? null,
  connectorOpts: {
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appRoot: __dirname,
  },
});

registerPraxiaLinkIpc(secureIpc, {
  getConfigDir: () => app.getPath("userData"),
  getBackendPort: () => backendPort,
  isUnlocked: () => isPraxiaLinkUnlocked(),
  getDeviceId: () => getDeviceId(app.getPath("userData")),
  getLicenseKey: () => readLicenseKey({ dir: app.getPath("userData") }),
});

// Ouvre une page du portail dans le navigateur par défaut. Le renderer ne passe
// QU'UN chemin (ex. "/compte") ; l'origine est construite ici et contrôlée
// (allow-list stricte : origine du portail uniquement). Sert au MDP/2FA/facturation.
secureIpc.handle("praxia:open-portal", async (event, rawPath: unknown) => {
  const portalUrl = resolvePortalUrl();
  const path = typeof rawPath === "string" && rawPath.startsWith("/") ? rawPath : "/";
  let target: URL;
  let allowed: URL;
  try {
    allowed = new URL(portalUrl);
    target = new URL(path, allowed);
  } catch {
    return { opened: false as const, reason: "invalid_url" };
  }
  if (target.protocol !== "https:" || target.host !== allowed.host) {
    return { opened: false as const, reason: "blocked" };
  }
  const result = await openExternalSafely(target.href, BrowserWindow.fromWebContents(event.sender));
  if (result === "refused") return { opened: false as const, reason: "blocked" };
  if (result === "canceled") return { opened: false as const, reason: "canceled" };
  return { opened: true as const };
});

// Démarre un checkout Stripe premium : le desktop demande au portail (Bearer
// licence) une URL de Checkout, puis l'ouvre dans le navigateur. La clé de
// licence n'est JAMAIS loggée. L'URL retournée est strictement validée
// (https + checkout.stripe.com uniquement) avant ouverture.
secureIpc.handle("praxia:premium-checkout", async (event) => {
  try {
    const key = readLicenseKey({ dir: app.getPath("userData") });
    if (!key) return { ok: false as const, reason: "no_license" };
    const portalUrl = resolvePortalUrl();
    const res = await fetch(`${portalUrl}/api/checkout/premium`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!res.ok) return { ok: false as const, reason: `http_${res.status}` };
    const data = (await res.json()) as { url?: string };
    const url = data.url;
    if (typeof url !== "string") return { ok: false as const, reason: "no_url" };
    const target = new URL(url);
    if (target.protocol !== "https:" || target.host !== "checkout.stripe.com") {
      return { ok: false as const, reason: "untrusted_url" };
    }
    // Seule confiance explicite « stripe-checkout » de l'app : URL renvoyée par le portail, vérifiée ci-dessus.
    const opened = await openExternalSafely(target.href, BrowserWindow.fromWebContents(event.sender), "stripe-checkout");
    if (opened === "refused") return { ok: false as const, reason: "untrusted_url" };
    if (opened === "canceled") return { ok: false as const, reason: "canceled" };
    return { ok: true as const };
  } catch {
    return { ok: false as const, reason: "error" };
  }
});

secureIpc.handle("praxia:ensure-default-model", async (_event) => {
  return defaultModelInstall.run();
});

// Installe un modèle CHOISI par l'utilisateur (onboarding step Modèle IA).
// Sécurité : l'id est validé contre l'allowlist INSTALLABLE_PRAXIA_MODELS —
// jamais de pull d'un tag arbitraire venu du renderer.
secureIpc.handle("praxia:install-model", async (event, modelId: unknown) => {
  if (typeof modelId !== "string") throw new Error("Identifiant de modèle invalide");
  if (modelId === selectedPraxiaModel.id) return defaultModelInstall.run();
  const model = findInstallableModel(modelId);
  if (!model) throw new Error("Modèle inconnu du catalogue Praxia");
  return installPraxiaModelOnce(model);
});

secureIpc.handle("praxia:remove-default-model", async (_event) => {
  const installer = new OllamaModelInstaller({ baseUrl: ollamaBaseUrl });
  await installer.remove(selectedPraxiaModel.id);
  return { removed: true as const, model: selectedPraxiaModel.id };
});

// Supprime un modèle PRÉCIS du catalogue (Réglages → Modèle IA, après bascule
// vers un autre modèle). Sécurité : id validé contre l'allowlist, et on refuse
// de supprimer le modèle de chat ACTIF — sinon l'assistant serait cassé.
secureIpc.handle("praxia:remove-model", async (event, modelId: unknown) => {
  if (typeof modelId !== "string") throw new Error("Identifiant de modèle invalide");
  const model = findInstallableModel(modelId);
  if (!model) throw new Error("Modèle inconnu du catalogue Praxia");
  const activeChatModel = readSelectedChatModel(app.getPath("userData")) ?? selectedPraxiaModel.id;
  if (model.id === activeChatModel) {
    throw new Error("Impossible de supprimer le modèle actuellement utilisé par l'assistant");
  }
  const installer = new OllamaModelInstaller({ baseUrl: ollamaBaseUrl });
  await installer.remove(model.id);
  return { removed: true as const, model: model.id };
});

secureIpc.handle("praxia:pick-case-documents", async (event) => {
  const focused = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
  const options: Electron.OpenDialogOptions = {
    title: "Ajouter des documents au dossier",
    properties: ["openFile", "openDirectory", "multiSelections"],
    buttonLabel: "Ajouter au dossier",
  };
  const result = focused ? await dialog.showOpenDialog(focused, options) : await dialog.showOpenDialog(options);
  const picked = normalizePickedDocumentPaths(result);
  if (picked.canceled || picked.paths.length === 0) return picked;
  // `directories` : le renderer n'écarte avant l'envoi que les fichiers d'un format refusé, jamais un dossier.
  return { ...picked, ...classifyPickedPaths(picked.paths), importGrant: await issueNativeImportGrant(picked.paths) };
});

secureIpc.handle("praxia:download-audit", async (event) => {
  const focused = BrowserWindow.fromWebContents(event.sender);
  if (focused === null) return { saved: false as const, reason: "no_window" };

  // Récupère l'audit log depuis le backend (POC : on prend la liste vide).
  // En prod : on lirait la chaîne Merkle persistée localement.
  const auditRows = await new Promise<unknown[]>((resolve) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: backendPort,
        path: "/v1/score",
        method: "GET",
        headers: { Authorization: `Bearer ${praxiaBridgeToken}` },
      },
      (res) => {
        let body = "";
        res.on("data", (chunk: Buffer) => (body += chunk.toString()));
        res.on("end", () => {
          try {
            resolve([JSON.parse(body)]);
          } catch {
            resolve([]);
          }
        });
      },
    );
    req.on("error", () => resolve([]));
    req.end();
  });

  const payload = {
    exported_at: new Date().toISOString(),
    machine: { platform: process.platform, hostname: os.hostname() },
    score: auditRows[0] ?? null,
    audit_entries: [],
    chain_head: "(pas encore initialisé sur cette installation)",
    format_version: 1,
  };

  const result = await dialog.showSaveDialog(focused, {
    title: "Exporter le registre Loi 25 / RGPD",
    defaultPath: `praxia-audit-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: "Audit Praxia (JSON)", extensions: ["json"] }],
  });
  if (result.canceled || !result.filePath) return { saved: false as const, reason: "cancelled" };

  try {
    writeFileSync(result.filePath, JSON.stringify(payload, null, 2), "utf-8");
    return { saved: true as const, path: result.filePath };
  } catch (e) {
    return { saved: false as const, reason: String(e) };
  }
});

secureIpc.handle("praxia:uninstall-preview", (_event) => {
  refuseInDevProfile("uninstall");
  return buildCurrentUninstallPreview();
});

secureIpc.handle(
  "praxia:confirm-uninstall",
  async (event, input: { confirmationPhrase?: unknown; targetIds?: unknown }) => {
    refuseInDevProfile("uninstall");
    const preview = buildCurrentUninstallPreview();
    if (input?.confirmationPhrase !== preview.confirmationPhrase) {
      throw new Error(`Saisissez exactement "${preview.confirmationPhrase}" pour confirmer.`);
    }
    const targets = selectUninstallTargets(preview, input.targetIds);
    if (!targets.some((target) => target.selected)) {
      return { started: false as const, reason: "no_targets" };
    }
    const focused = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    const confirmed = await confirmNativeUninstall(targets, focused);
    if (!confirmed) return { started: false as const, reason: "cancelled" };
    return startUninstallHelper(targets);
  },
);

// OAuth interactif (Gmail/Microsoft) : un seul flux à la fois. Conservé ici pour
// que praxia:oauth-cancel puisse interrompre le flux en cours (bouton « Annuler »
// du dialog renderer) au lieu d'attendre le timeout de 5 min.
let activeOAuthAbort: AbortController | null = null;

// Identifiants des clients OAuth : app construite, valeur du build seulement (l'identifiant décide du compte auquel
// partent les jetons) ; absente, le connecteur reste non configuré. Dev : `process.env` (bakée si présente au build).
const msClientId = (): string | undefined =>
  oauthClientId({ isPackaged: app.isPackaged, baked: BAKED_OAUTH.PRAXIA_MS_CLIENT_ID, runtime: process.env.PRAXIA_MS_CLIENT_ID });
const googleClientId = (): string | undefined =>
  oauthClientId({
    isPackaged: app.isPackaged,
    baked: BAKED_OAUTH.PRAXIA_GOOGLE_CLIENT_ID,
    runtime: process.env.PRAXIA_GOOGLE_CLIENT_ID,
  });
// Règle des liens externes : l'URL d'autorisation OAuth n'est de confiance que pour le client_id de Praxia.
setOauthClientIds({ google: googleClientId, microsoft: msClientId });

secureIpc.handle("praxia:oauth-microsoft-configured", (_event) => {
  return microsoftOauthConfig(msClientId()).isConfigured;
});

secureIpc.handle("praxia:oauth-microsoft", async (_event) => {
  activeOAuthAbort?.abort();
  const ctrl = new AbortController();
  activeOAuthAbort = ctrl;
  try {
    return await runMicrosoftOAuth(msClientId(), { signal: ctrl.signal });
  } finally {
    if (activeOAuthAbort === ctrl) activeOAuthAbort = null;
  }
});

secureIpc.handle("praxia:oauth-google-configured", (_event) => {
  return googleOauthConfig(googleClientId()).isConfigured;
});

secureIpc.handle("praxia:oauth-google", async (_event) => {
  activeOAuthAbort?.abort();
  const ctrl = new AbortController();
  activeOAuthAbort = ctrl;
  try {
    return await runGoogleOAuth(googleClientId(), { signal: ctrl.signal });
  } finally {
    if (activeOAuthAbort === ctrl) activeOAuthAbort = null;
  }
});

secureIpc.handle("praxia:oauth-cancel", (_event) => {
  activeOAuthAbort?.abort();
});

// ---- Cloud vault IPC handlers (premium-gated) ---------------------------

function vaultPreconditions():
  | { ok: true; portalUrl: string; licenseKey: string; dataRoot: string; keyHex: string }
  | { ok: false; reason: "not_premium" | "locked" | "no_license" | "no_storage" } {
  const userData = app.getPath("userData");
  if (readLicenseState({ dir: userData, now: Date.now() }).tier !== "premium") {
    return { ok: false, reason: "not_premium" };
  }
  const licenseKey = readLicenseKey({ dir: userData });
  if (!licenseKey) return { ok: false, reason: "no_license" };
  if (praxiaStorage === null) return { ok: false, reason: "no_storage" };
  if (praxiaDbKeyHex === null) return { ok: false, reason: "locked" };
  return {
    ok: true,
    portalUrl: resolvePortalUrl(),
    licenseKey,
    dataRoot: praxiaStorage.dataRoot,
    keyHex: praxiaDbKeyHex,
  };
}

secureIpc.handle("praxia:vault-status", async (_event) => {
  const pre = vaultPreconditions();
  if (!pre.ok) return { available: false, reason: pre.reason };
  const { portalUrl, licenseKey } = pre;
  try {
    const m = await createVaultHttpClient({ portalUrl, licenseKey }).getManifest();
    return { available: true, ...m };
  } catch {
    return { available: false, reason: "unreachable" };
  }
});

secureIpc.handle("praxia:vault-backup", async (_event) => {
  refuseInDevProfile("vault-backup");
  const pre = vaultPreconditions();
  if (!pre.ok) return { ok: false, reason: pre.reason };
  const { portalUrl, licenseKey, dataRoot, keyHex } = pre;
  const dbPath = path.join(dataRoot, "praxia.db");
  const tmp = path.join(dataRoot, "praxia.db.snapshot");
  try {
    await snapshotEncryptedDb({ srcPath: dbPath, keyHex, destPath: tmp });
    try {
      // Lecture asynchrone : le snapshot chiffré peut peser des centaines de Mo.
      // `readFileSync` ici bloquait le process principal le temps de toute la lecture.
      const bytes = await readFileAsync(tmp);
      const res = await backupBytes(bytes, createVaultHttpClient({ portalUrl, licenseKey }), 4 * 1024 * 1024);
      return { ok: true as const, chunkCount: res.chunkCount };
    } finally {
      if (existsSync(tmp)) rmSync(tmp, { force: true });
    }
  } catch (err) {
    // Never log the license key; log only a generic message.
    process.stderr.write(`[vault-backup] failed: ${String(err)}\n`);
    return { ok: false as const, reason: "backup_failed" };
  }
});

secureIpc.handle("praxia:vault-restore", async (_event) => {
  refuseInDevProfile("vault-restore");
  const pre = vaultPreconditions();
  if (!pre.ok) return { ok: false, reason: pre.reason };
  const { portalUrl, licenseKey, dataRoot, keyHex } = pre;
  const dbPath = path.join(dataRoot, "praxia.db");
  const incoming = path.join(dataRoot, "praxia.db.incoming");
  let bytes: Buffer;
  try {
    bytes = await restoreBytes(createVaultHttpClient({ portalUrl, licenseKey }));
  } catch (err) {
    process.stderr.write(`[vault-restore] download failed: ${String(err)}\n`);
    return { ok: false as const, reason: "backup_failed" };
  }
  if (bytes.length === 0) return { ok: false as const, reason: "empty_backup" };
  // Écriture asynchrone : le snapshot restauré peut peser des centaines de Mo.
  // `writeFileSync` ici bloquait le process principal le temps de toute l'écriture.
  // Mode 0o600 et ordre des opérations inchangés (écriture AVANT le swap destructif).
  await writeFileAsync(incoming, bytes, { mode: 0o600 });
  // INTEGRITY GATE: the incoming must open with the SAME master key before we swap.
  try {
    const probe = openEncryptedDb({ path: incoming, key: Buffer.from(keyHex, "hex"), readonly: true });
    probe.pragma("user_version");
    probe.close();
  } catch {
    if (existsSync(incoming)) rmSync(incoming, { force: true });
    return { ok: false as const, reason: "invalid_backup" };
  }
  // Stop the backend (releases praxia.db handles), swap, restart.
  // await ensures the process has fully exited before the rename — required on
  // Windows where an alive child still holds the DB file handle (EPERM/EBUSY).
  await stopBackendAndWait();
  const swap = safeReplaceDb({ dbPath, incomingPath: incoming });
  try {
    await unlockAndRestartServices();
  } catch (err) {
    process.stderr.write(`[vault-restore] restart failed after swap: ${String(err)}\n`);
    return { ok: false as const, reason: "restart_failed", backupKept: swap.hadPrevious };
  }
  return { ok: true as const, backupKept: swap.hadPrevious };
});

// Crash reporting local (aucun upload) — doit démarrer avant app ready.
startLocalCrashReporter();

/** CSP renderer courante (dépend de la config Praxia Link : origines de l'hôte LAN). */
function currentRendererCsp(): string {
  const linkConfig = loadLinkConfig(app.getPath("userData"));
  return rendererCsp({ isDev, backendPort, extraConnectOrigins: resolveLinkConnectOrigins(linkConfig) });
}

// Sécurité : appliquer les gardes à TOUTE webContents (fenêtre principale ou
// éventuelle frame secondaire), pas seulement à mainWindow.
app.on("web-contents-created", (_event, contents) => {
  // Deny-by-default: even trusted origins (app://praxia in prod, Vite in dev)
  // must not spawn a second BrowserWindow.
  // Règle des liens externes (external-links.ts) : https seulement, hôte de confiance ouvert
  // directement, autre hôte après confirmation native, tout le reste refusé. Mode sonde : rien ne part.
  contents.setWindowOpenHandler(
    createWindowOpenHandler((url) => {
      if (!windowOpenOpensExternally(url, probeDir !== null)) return;
      void openExternalSafely(url, BrowserWindow.fromWebContents(contents)).catch(() => undefined);
    }),
  );
  // Bloquer navigation ET redirections serveur hors de l'origine renderer fiable
  // (app://praxia en prod, http://localhost:5173 en dev).
  contents.on("will-navigate", (event, nextUrl) => {
    if (!isTrustedRendererUrl(nextUrl, isDev, trustedRendererUrl)) event.preventDefault();
  });
  contents.on("will-redirect", (event, nextUrl) => {
    if (!isTrustedRendererUrl(nextUrl, isDev, trustedRendererUrl)) event.preventDefault();
  });
});

void app.whenReady().then(async () => {
  try {
    backendPort = await resolveBackendPort(PREFERRED_BACKEND_PORT);
    if (backendPort !== PREFERRED_BACKEND_PORT) {
      process.stdout.write(`[backend] port ${PREFERRED_BACKEND_PORT} occupé, moteur sur le port ${backendPort}.\n`);
    }
  } catch (err) {
    backendPortError =
      "Aucun port local n'est disponible pour démarrer le moteur Praxia. Fermez les applications qui occupent des ports réseau locaux puis relancez Praxia.";
    process.stderr.write(`[backend] ${err instanceof Error ? err.message : String(err)}\n`);
  }
  if (!isDev) {
    registerAppProtocolHandler(protocol, PACKAGED_RENDERER_BUNDLE_ROOT, currentRendererCsp);
  }

  applyAppMenu({ appName: "Praxia", isMac: process.platform === "darwin", probe: probeDir !== null });

  // Identité d'app requise pour que les notifications natives Windows s'attribuent
  // correctement et que leur clic revienne à l'app (no-op sur macOS).
  app.setAppUserModelId("com.illith.praxia");

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    // Splash `data:` : page statique trusted (pas de script). Ne pas lui coller
    // la CSP renderer (prod sans style-src unsafe-inline casserait le spinner).
    if (details.url.startsWith("data:")) {
      callback({ responseHeaders: { ...details.responseHeaders } });
      return;
    }
    // Poste client Praxia Link : la connexion à l'hôte du cabinet (LAN/Tailscale)
    // doit passer la CSP, sinon `fetch` vers l'hôte est bloqué par le renderer.
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [currentRendererCsp()],
      },
    });
  });

  // Poste client Praxia Link sur LAN : le certificat auto-signé de l'hôte n'est
  // vérifiable que par épinglage SPKI (cf. pairing). Pour toute autre origine,
  // on retombe sur la vérification Chromium standard (-3).
  session.defaultSession.setCertificateVerifyProc((request, callback) => {
    const linkConfig = loadLinkConfig(app.getPath("userData"));
    if (isPraxiaLinkClientMode(linkConfig) && shouldPinHostCertificate(request.hostname, linkConfig)) {
      callback(verifyLanCertificatePin(request.certificate.data, linkConfig.certPin) ? 0 : -2);
      return;
    }
    callback(-3);
  });

  // Praxia est local-first : aucun besoin légitime de caméra/micro/géoloc/
  // notifications/etc. On refuse toute demande de permission (deny-all).
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  session.defaultSession.setPermissionCheckHandler(() => false);

  // Mode sonde : l'écran seul, puis rien d'autre (ni storage.json, ni Link, ni services, ni mise à jour, ni licence).
  if (probeDir !== null) {
    const dir = probeDir;
    createWindow();
    let traced = false;
    mainWindow?.webContents.on("did-finish-load", () => {
      // La page d'attente (data:) ne compte pas : seule la trace du vrai écran prouve que l'app s'affiche.
      const url = mainWindow?.webContents.getURL() ?? "";
      if (traced || url === "" || url.startsWith("data:")) return;
      traced = true;
      writeFileSync(
        path.join(dir, PROBE_READY_FILE),
        probeReadyText(probeNonce, app.commandLine.hasSwitch("use-mock-keychain")),
        { mode: 0o600 },
      );
      process.stderr.write(`[probe] probe-ready\n`);
    });
    loadRendererApp();
    return;
  }

  praxiaStorage = loadExistingStorageConfig();
  praxiaLegalSettings = loadLegalSettings(app.getPath("userData"));

  // Fenêtre d'abord : on ouvre la fenêtre (page d'attente) immédiatement pour
  // éviter le gel perçu pendant que les services locaux démarrent (Ollama +
  // backend, jusqu'à ~60 s pour un utilisateur de retour).
  createWindow();

  const bootLinkConfig = loadLinkConfig(app.getPath("userData"));
  if (isPraxiaLinkClientMode(bootLinkConfig)) {
    // Poste client : ni stockage local, ni backend/Ollama — juste Touch ID +
    // un ping de l'hôte du cabinet pour ouvrir la session Link.
    try {
      refuseInDevProfile("praxia-link-client");
      await startClientSession({
        config: bootLinkConfig,
        requireTouchId: () => requireTouchId("Déverrouiller Praxia"),
      });
      praxiaLinkClientLocked = false;
      armIdleLock();
    } catch (err) {
      process.stderr.write(
        `[praxia-link] session client au démarrage: ${err instanceof Error ? err.message : String(err)}\n`,
      );
    }
  } else if (
    praxiaStorage !== null &&
    isDatabaseInitialized(praxiaStorage.dataRoot) &&
    (!(await hasExistingKey(app.getPath("userData"))) || (await isRestoreUnverified(app.getPath("userData"))))
  ) {
    // Base présente sans clé sur ce Mac (ou clé restaurée pas encore prouvée) : aucun service, jamais de clé neuve.
    // La fenêtre propose « Restaurer avec la phrase de récupération » (praxia:onboarding-state → restoreRequired).
    process.stderr.write("[startup] base présente sans clé : services non démarrés, restauration par la phrase proposée\n");
  } else if (praxiaStorage !== null && !(await charterStartGate.startAllowed())) {
    // Stockage configuré mais charte non finalisée (relance au milieu de l'accueil, ou poste installé avant la
    // charte) : aucun service au démarrage, ni Touch ID ni accès aux dossiers. La fenêtre reste ouverte : l'accueil
    // reprend à l'étape charte (praxia:onboarding-state) et démarre lui-même les services.
    process.stderr.write("[startup] charte non finalisée : services locaux non démarrés, l'accueil reprend\n");
  } else if (praxiaStorage !== null && (await charterStartGate.startAllowed())) {
    // IA embarquée (Ollama, MLX) : macOS 14 minimum. Sur macOS 12 ou 13 l'app se lance mais le moteur local ne
    // démarre pas ; on le dit clairement AVANT de tenter le démarrage, au lieu d'un échec sans explication.
    const aiSupport = embeddedAiSupport({ platform: process.platform, systemVersion: process.getSystemVersion() });
    if (!aiSupport.supported) {
      process.stderr.write(`[startup] macOS ${aiSupport.systemVersion} : IA embarquée non prise en charge (macOS ${aiSupport.requiredMajor} requis)\n`);
      const options = embeddedAiWarningDialog(aiSupport.systemVersion);
      const { response } =
        mainWindow !== null && !mainWindow.isDestroyed()
          ? await dialog.showMessageBox(mainWindow, options)
          : await dialog.showMessageBox(options);
      if (response !== EMBEDDED_AI_WARNING_CONTINUE) {
        app.quit();
        return;
      }
    }
    const boot = await runBootWithRetry({
      run: async (attempt) => {
        await startLocalServices(backendHealthTimeoutMs(attempt));
      },
      // Seuls les échecs des services (Ollama, backend, /health) se réessaient ;
      // Touch ID annulé, clé indéchiffrable ou binaire absent ferment comme avant.
      isRetriable: isRetriableBootError,
      askRetry: async (err) => {
        process.stderr.write(`[startup] ${String(err)}\n`);
        // Le message seul (sans « BootServiceError: ») : il peut être celui destiné à l'avocat (échec de migration).
        const options = startupRetryDialogOptions(err instanceof Error ? err.message : String(err));
        const { response } =
          mainWindow !== null && !mainWindow.isDestroyed()
            ? await dialog.showMessageBox(mainWindow, options)
            : await dialog.showMessageBox(options);
        return response === options.defaultId;
      },
    });
    if (!boot.ok) {
      const err = boot.error;
      const detail =
        err instanceof OllamaBinaryMissingError
          ? `Binaire Ollama introuvable pour ${err.platformKey}. Lance scripts/fetch-ollama.sh avant de packager.`
          : String(err);
      process.stderr.write(`[startup] ${detail}\n`);
      // « Quitter » choisi : l'utilisateur a déjà vu l'erreur.
      if (boot.reason === "fatal" && !(err instanceof MigrationConsentDeclinedError)) {
        dialog.showErrorBox("Praxia : démarrage local indisponible", detail);
      }
      app.quit();
      return;
    }
  }

  // Backend prêt (ou onboarding si pas de stockage) : on charge le vrai renderer.
  loadRendererApp();

  // Poste client dont la session Link n'a pas pu ouvrir (Touch ID refusé, hôte
  // injoignable) : bascule sur l'écran de verrouillage habituel (LockGate) au
  // lieu de laisser une app vide sans backend.
  if (isPraxiaLinkClientMode(bootLinkConfig) && praxiaLinkClientLocked) {
    mainWindow?.webContents.send("praxia:locked");
  }

  // Enregistre le détecteur GLiNER (masquage des noms de personnes avant envoi
  // LLM cloud premium). Coût démarrage NUL : simple enregistrement, le modèle ONNX ne se
  // charge qu'au premier chat cloud consenti (cf. gliner-bootstrap.ts). Hors du
  // chemin critique : appelé après le chargement du renderer.
  registerGlinerDetector();

  // Vérifie les MAJ du pack juridique ~30s après l'ouverture (laisse le backend
  // local se stabiliser), puis toutes les 6h. NOTIFICATION uniquement — jamais
  // d'installation auto. Les erreurs sont avalées dans checkLegalPackUpdate.
  setTimeout(() => void checkLegalPackUpdate(Date.now()), 30_000);
  const legalUpdateTimer = setInterval(() => void checkLegalPackUpdate(Date.now()), LEGAL_CHECK_INTERVAL_MS);
  legalCheckIntervalRef = legalUpdateTimer;

  // Auto-update de l'APP (electron-updater) : init + 1er check ~40s après le boot
  // (laisse le réseau/services se stabiliser), puis toutes les 6h. Télécharge en
  // fond, propose le redémarrage via le bandeau. No-op hors app packagée. Fail-safe.
  // Profil d'essai : aucune mise à jour automatique (cf. appUpdatesDisabled).
  if (appUpdatesDisabled) {
    process.stderr.write(`[app-update] ${devProfileRefusal(true, "app-update", devTrialMode ?? "profile")}\n`);
  } else {
    initAppUpdater(() => mainWindow);
    setTimeout(() => void checkForAppUpdate(), 40_000);
    const appUpdateTimer = setInterval(() => void checkForAppUpdate(), LEGAL_CHECK_INTERVAL_MS);
    appUpdateTimer.unref?.();
  }

  // Revalidation licence déjà activée : 1er tick ~40 s (réseau stable), puis 6 h.
  // `network` = no-op (grâce 7 j). `revoked` / `seat_in_use` = purge cache +
  // LicenseGate. La clé n'est jamais journalisée.
  licenseRevalidateDispose?.();
  licenseRevalidateDispose = scheduleLicenseRevalidate({
    getContext: () => {
      const dir = app.getPath("userData");
      const licenseKey = readLicenseKey({ dir });
      if (licenseKey === null) return null;
      return {
        baseUrl: resolvePortalUrl(),
        licenseKey,
        deviceId: getDeviceId(dir),
        dir,
      };
    },
    refreshCache: refreshLicenseValidatedAt,
    clearCache: clearLicenseCache,
    onInvalidated: (reason) => {
      process.stderr.write(`[license] revalidate: ${reason}\n`);
      mainWindow?.webContents.send("praxia:license-invalidated");
    },
  }).dispose;

  // Santé mémoire poussée au renderer (pastille TopBar) : premier envoi à 8 s
  // (laisse le backend/Ollama se stabiliser), puis toutes les 5 s. PUR côté
  // calcul (performance-advisor) ; un échec est sans conséquence (best-effort).
  setTimeout(() => void emitPerformanceState(), 8_000);
  perfTimerRef = setInterval(() => void emitPerformanceState(), 5_000);

  // Warmup différé du sidecar de stats de la bibliothèque pour les packs DÉJÀ
  // installés (les nouvelles installations le calculent pendant l'install ; le
  // GROUP BY ~80 s n'a lieu qu'une fois par version de pack — idempotent).
  // Hors chemin critique, best-effort : un échec laisse l'en-tête en mode
  // dégradé (titre seul), jamais d'impact sur le boot.
  setTimeout(() => {
    void (async () => {
      try {
        const settings = currentLegalSettings();
        if (praxiaStorage === null || settings.selectedJurisdictionId === null) return;
        // « Serveur seul » : un ancien pack resté sur le disque n'est plus lu, on ne le migre ni ne l'indexe.
        if (!legalPackStillUsed(settings.selectedJurisdictionId)) return;
        const manager = legalPackManager();
        if (manager === null) return;
        const status = await manager.getStatus(settings.selectedJurisdictionId);
        if (status.status === "installed") {
          // Chiffrement-au-repos : migrer tout search.sqlite plaintext résiduel des
          // installs antérieurs au chiffrement. Idempotent, best-effort, différé (ne
          // rallonge pas le cold-start). Tant qu'un index reste plaintext, la lecture
          // chiffrée renvoie [] (recherche temporairement vide, PAS cassée). NE JAMAIS
          // logger la clé.
          if (praxiaDbKeyHex !== null) {
            try {
              const { migrated } = await migrateLegalPackEncryption({
                dataRoot: praxiaStorage.dataRoot,
                keyHex: praxiaDbKeyHex,
              });
              if (migrated.length > 0) {
                process.stdout.write(
                  `[legal-pack] chiffrement-au-repos : ${migrated.length} index migré(s)\n`,
                );
              }
            } catch (err) {
              process.stderr.write(`[legal-pack] migration chiffrement échouée: ${String(err)}\n`);
            }
          }
          await ensureLegalLibraryStatsSidecar(status.activeDir);
          // Reprise des paliers additionnels (jurisprudence) au démarrage. L'install
          // initiale ne les déclenche qu'après une pose FRAÎCHE du Cœur (~l.781) :
          // si le Cœur était déjà présent, ou si un build de palier a été interrompu
          // (app fermée pendant l'indexation ~22 Go), rien ne les reprenait malgré le
          // « re-tenté au prochain lancement » documenté. Idempotent et best-effort :
          // installSingleTier saute tout palier déjà à jour.
          // Pas en « serveur seul » : ces paliers (≈ 22 Go) ne seraient jamais consultés.
          if (legalPackStillUsed(settings.selectedJurisdictionId)) {
            installAdditionalLegalTiersInBackground(manager, settings.selectedJurisdictionId);
          }
        }
      } catch (err) {
        process.stderr.write(`[legal-pack] stats sidecar boot warm-up failed: ${String(err)}\n`);
      }
    })();
  }, 60_000);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      // Les services tournent déjà à ce stade : on recrée la fenêtre puis on
      // charge directement le vrai renderer.
      createWindow();
      loadRendererApp();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", (event) => {
  if (quitCleanupStarted) return;
  quitCleanupStarted = true;
  // La phrase de récupération ne survit pas à la fermeture dans le presse-papiers.
  recoveryClipboard.clearIfStillCopied();
  event.preventDefault();
  if (legalCheckIntervalRef !== null) {
    clearInterval(legalCheckIntervalRef);
    legalCheckIntervalRef = null;
  }
  if (perfTimerRef !== null) {
    clearInterval(perfTimerRef);
    perfTimerRef = null;
  }
  if (licenseRevalidateDispose !== null) {
    licenseRevalidateDispose();
    licenseRevalidateDispose = null;
  }
  idleLock?.stop();
  stopBackend();
  void stopHostGateways(loadLinkConfig(app.getPath("userData"))).catch(() => {});
  void stopOllama()
    .catch((err) => {
      process.stderr.write(`[ollama] failed to stop cleanly: ${String(err)}\n`);
    })
    .finally(() => app.quit());
});

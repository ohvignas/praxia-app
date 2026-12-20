// Activation de licence Praxia côté desktop.
//
// SÉCURITÉ : la clé de licence est un secret. On ne la journalise JAMAIS
// (stdout/stderr/crash-report) et on ne la persiste JAMAIS EN CLAIR. Le cache
// local contient l'empreinte SHA-256 (16 hex) + le statut renvoyé par le portail
// + la clé brute (pour authentifier les requêtes du coffre cloud en tant que
// Bearer), le tout chiffré via Electron `safeStorage` (clé liée à la session OS).
// La clé brute n'est jamais loggée.
//
// Le portail (`POST {portalUrl}/api/license/validate`) renvoie un
// `LicenseValidationResult`. Hors-ligne, on accepte une licence préalablement
// validée pendant une fenêtre de grâce (`LICENSE_GRACE_DAYS`).
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { guardedSafeStorage as safeStorageGuard } from "./safe-storage-guard";

export type PlanTier = "standard" | "premium";

export const LICENSE_GRACE_DAYS = 7;
const GRACE_MS = LICENSE_GRACE_DAYS * 24 * 60 * 60 * 1000;
const DEVICE_ID_FILE = "device-id";
const LICENSE_CACHE_FILE = "license.bin";

/** Réponse brute du portail (miroir de packages/praxia-portal licensing.ts). */
interface LicenseValidationResult {
  valid: boolean;
  seat?: number;
  status: "active" | "past_due" | "canceled" | "unknown" | "invalid" | "seat_in_use";
  updatesAllowed: boolean;
  tier?: PlanTier;
}

export interface LicenseActivationResult {
  valid: boolean;
  status: string;
  seat?: number;
  offlineGrace: boolean;
  /** Droit aux mises à jour (packs juridiques + app). Faux sur abonnement expiré. */
  updatesAllowed: boolean;
  tier: PlanTier;
  error?: string;
}

/** Contenu chiffré dans `license.bin` via safeStorage (garde : safe-storage-guard.ts). */
interface LicenseCache {
  fingerprint: string;
  status: string;
  seat?: number;
  /** Email du compte portail, décodé du payload de la clé. PII — jamais loggé. */
  email?: string;
  /** Clé brute de licence, chiffrée au repos via safeStorage, utilisée comme
   *  Bearer pour authentifier les requêtes du coffre cloud. Jamais loggée. */
  key?: string;
  updatesAllowed: boolean;
  validatedAt: number;
  tier?: PlanTier;
}

/**
 * Identité du compte praxia.illith.com rattaché à cette installation. Dérivée
 * de la clé de licence (email + siège) + du statut d'abonnement. Sert à
 * pré-remplir le Profil et la Facturation. `null` si aucune licence validée.
 */
export interface AccountIdentity {
  email: string | null;
  seat: number | null;
  status: string;
}

/**
 * Décode l'email du payload de la clé de licence (`lic_<base64url>.<sig>`).
 * Best-effort : retourne null si le format est inattendu. Ne valide PAS la
 * signature (la validation reste côté portail) — sert uniquement à afficher
 * l'identité du compte. Ne journalise jamais la clé.
 */
export function decodeLicenseEmail(key: string): string | null {
  const trimmed = key.trim();
  if (!trimmed.startsWith("lic_")) return null;
  const encoded = trimmed.slice("lic_".length).split(".")[0];
  if (!encoded) return null;
  try {
    const json = Buffer.from(encoded, "base64url").toString("utf8");
    const parsed = JSON.parse(json) as unknown;
    if (typeof parsed !== "object" || parsed === null) return null;
    const email = (parsed as Record<string, unknown>).email;
    return typeof email === "string" && email.length > 0 ? email : null;
  } catch {
    return null;
  }
}

/**
 * Identifiant d'appareil stable (non secret). Chargé ou créé à `userData/device-id`
 * (forme UUID en clair, fichier 0o600). Lie une activation de siège à cette MACHINE
 * côté portail.
 *
 * Un fichier existant est TOUJOURS préservé (aucune migration : les installs actuels
 * gardent leur id). Pour un install NEUF (après un wipe / une réinstallation), l'id est
 * DÉRIVÉ de l'identifiant matériel de la machine (IOPlatformUUID sur macOS) au lieu d'un
 * UUID aléatoire : ainsi un wipe ne change plus l'appareil vu par le portail, et la
 * ré-activation ne se fait plus refuser en `seat_in_use`. L'id matériel brut n'est jamais
 * stocké ni transmis : on renvoie un UUID dérivé par hachage. Si l'id matériel est
 * indisponible (plateforme non supportée, VM, échec `ioreg`), on retombe sur un UUID
 * aléatoire (comportement historique).
 */
export function getDeviceId(dir: string, opts?: { readHardwareId?: () => string | null }): string {
  const file = join(dir, DEVICE_ID_FILE);
  if (existsSync(file)) {
    const existing = readFileSync(file, "utf8").trim();
    if (existing.length > 0) return existing;
  }
  let hardwareId: string | null = null;
  try {
    hardwareId = (opts?.readHardwareId ?? readMachineHardwareId)();
  } catch {
    hardwareId = null;
  }
  const deviceId =
    hardwareId !== null && hardwareId.trim().length > 0
      ? deriveStableDeviceId(hardwareId.trim())
      : randomUUID();
  writeFileSync(file, `${deviceId}\n`, { mode: 0o600 });
  chmodPrivate(file);
  return deviceId;
}

/**
 * Dérive un id d'appareil déterministe et de forme UUID (8-4-4-4-12 hex minuscule) à
 * partir de l'identifiant matériel de la machine. Haché (SHA-256) pour ne JAMAIS exposer
 * l'identifiant matériel brut ; la forme UUID garde le contrat inchangé côté portail.
 */
function deriveStableDeviceId(hardwareId: string): string {
  const h = createHash("sha256").update(`praxia-device-v1:${hardwareId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/**
 * Identifiant matériel stable de la machine, ou `null` si indisponible. macOS :
 * `IOPlatformUUID` (via `ioreg`), stable pour une machine physique donnée et inchangé
 * par un wipe du userData. Best-effort : tout échec (timeout, parsing, hors macOS) → null,
 * et le caller retombe sur un UUID aléatoire.
 */
function readMachineHardwareId(): string | null {
  if (process.platform !== "darwin") return null;
  try {
    const out = execFileSync("/usr/sbin/ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"], {
      encoding: "utf8",
      timeout: 3000,
    });
    const match = /"IOPlatformUUID"\s*=\s*"([^"]+)"/.exec(out);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function fingerprintKey(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}

function chmodPrivate(path: string): void {
  try {
    chmodSync(path, 0o600);
  } catch {
    // best-effort (ex. systèmes de fichiers sans permissions POSIX).
  }
}

function writeCache(dir: string, cache: LicenseCache): void {
  // Fail-secure : sans chiffrement OS disponible, on n'écrit RIEN en clair.
  if (!safeStorageGuard.isEncryptionAvailable()) return;
  const blob = safeStorageGuard.encryptString(JSON.stringify(cache));
  const file = join(dir, LICENSE_CACHE_FILE);
  writeFileSync(file, blob, { mode: 0o600 });
  chmodPrivate(file);
}

function readCache(dir: string): LicenseCache | null {
  // Fichier d'abord : sans cache, aucun appel au Trousseau (safeStorage) n'est nécessaire.
  const file = join(dir, LICENSE_CACHE_FILE);
  if (!existsSync(file)) return null;
  if (!safeStorageGuard.isEncryptionAvailable()) return null;
  try {
    const blob = readFileSync(file);
    const parsed = JSON.parse(safeStorageGuard.decryptString(blob)) as unknown;
    return isLicenseCache(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function graceResult(cache: LicenseCache): LicenseActivationResult {
  return {
    valid: true,
    status: cache.status,
    ...(cache.seat !== undefined ? { seat: cache.seat } : {}),
    offlineGrace: true,
    updatesAllowed: cache.updatesAllowed,
    tier: cache.tier ?? "standard",
  };
}

function withinGrace(cache: LicenseCache, now: number): boolean {
  return now - cache.validatedAt <= GRACE_MS;
}

/**
 * Active une licence en interrogeant le portail. En cas d'erreur réseau, replie
 * sur le cache hors-ligne si encore dans la fenêtre de grâce. Ne journalise
 * jamais la clé.
 */
export async function activateLicense(input: {
  dir: string;
  portalUrl: string;
  key: string;
  deviceId: string;
  now: number;
  fetchImpl?: typeof fetch;
}): Promise<LicenseActivationResult> {
  const { dir, portalUrl, key, deviceId, now } = input;
  const doFetch = input.fetchImpl ?? fetch;

  let portalResult: LicenseValidationResult;
  try {
    const response = await doFetch(`${portalUrl}/api/license/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ key, deviceId }),
    });
    if (!response.ok) {
      return {
        valid: false,
        status: "unknown",
        offlineGrace: false,
        updatesAllowed: false,
        tier: "standard",
        error: "portal_error",
      };
    }
    const parsed = (await response.json()) as unknown;
    if (!isLicenseValidationResult(parsed)) {
      return {
        valid: false,
        status: "unknown",
        offlineGrace: false,
        updatesAllowed: false,
        tier: "standard",
        error: "portal_error",
      };
    }
    portalResult = parsed;
  } catch {
    // Réseau indisponible : on tente la grâce hors-ligne.
    const cache = readCache(dir);
    if (cache !== null && withinGrace(cache, now)) return graceResult(cache);
    return {
      valid: false,
      status: "unknown",
      offlineGrace: false,
      updatesAllowed: false,
      tier: "standard",
      error: "offline",
    };
  }

  if (portalResult.valid) {
    const email = decodeLicenseEmail(key);
    writeCache(dir, {
      fingerprint: fingerprintKey(key),
      status: portalResult.status,
      ...(portalResult.seat !== undefined ? { seat: portalResult.seat } : {}),
      ...(email !== null ? { email } : {}),
      key,
      updatesAllowed: portalResult.updatesAllowed,
      validatedAt: now,
      ...(portalResult.tier ? { tier: portalResult.tier } : {}),
    });
  }
  return {
    valid: portalResult.valid,
    status: portalResult.status,
    ...(portalResult.seat !== undefined ? { seat: portalResult.seat } : {}),
    offlineGrace: false,
    updatesAllowed: portalResult.updatesAllowed,
    tier: portalResult.tier ?? "standard",
  };
}

/**
 * Lit l'état de licence sans réseau (utilisé par le gate au démarrage). Valide
 * uniquement si le cache existe et reste dans la fenêtre de grâce.
 */
export function readLicenseState(input: { dir: string; now: number }): LicenseActivationResult {
  const cache = readCache(input.dir);
  if (cache !== null && withinGrace(cache, input.now)) return graceResult(cache);
  return { valid: false, status: "unknown", offlineGrace: false, updatesAllowed: false, tier: "standard" };
}

function isLicenseValidationResult(value: unknown): value is LicenseValidationResult {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.valid === "boolean" &&
    typeof item.status === "string" &&
    typeof item.updatesAllowed === "boolean" &&
    (item.seat === undefined || typeof item.seat === "number") &&
    (item.tier === undefined || item.tier === "standard" || item.tier === "premium")
  );
}

function isLicenseCache(value: unknown): value is LicenseCache {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.fingerprint === "string" &&
    typeof item.status === "string" &&
    typeof item.updatesAllowed === "boolean" &&
    typeof item.validatedAt === "number" &&
    (item.seat === undefined || typeof item.seat === "number") &&
    (item.email === undefined || typeof item.email === "string") &&
    (item.key === undefined || typeof item.key === "string") &&
    (item.tier === undefined || item.tier === "standard" || item.tier === "premium")
  );
}

/**
 * Lit l'identité du compte rattaché (email + siège + statut) depuis le cache
 * chiffré, sans réseau. Retourne l'identité même hors fenêtre de grâce (info
 * d'affichage), `null` si aucune licence n'a jamais été validée.
 */
export function readAccountIdentity(input: { dir: string }): AccountIdentity | null {
  const cache = readCache(input.dir);
  if (cache === null) return null;
  return {
    email: cache.email ?? null,
    seat: cache.seat ?? null,
    status: cache.status,
  };
}

/**
 * Lit la clé de licence brute (déchiffrée du cache safeStorage) pour authentifier
 * les requêtes du coffre cloud. null si absente. Jamais loggée.
 */
export function readLicenseKey(input: { dir: string }): string | null {
  const cache = readCache(input.dir);
  return cache?.key ?? null;
}

/**
 * Prolonge la fenêtre de grâce après une revalidation portail OK.
 * No-op s'il n'y a pas de cache. Ne journalise jamais la clé.
 */
export function refreshLicenseValidatedAt(dir: string, now: number): boolean {
  const cache = readCache(dir);
  if (cache === null) return false;
  writeCache(dir, { ...cache, validatedAt: now });
  return true;
}

/**
 * Purge le cache local (révocation / siège pris). `readLicenseState` redevient
 * invalide → même UX que l'activation échouée (LicenseGate). Best-effort.
 */
export function clearLicenseCache(dir: string): void {
  const file = join(dir, LICENSE_CACHE_FILE);
  try {
    if (existsSync(file)) unlinkSync(file);
  } catch {
    // best-effort (ex. fichier déjà absent / FS en lecture seule).
  }
}

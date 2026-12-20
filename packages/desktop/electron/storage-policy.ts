import { accessSync, lstatSync, mkdirSync, realpathSync, statfsSync } from "node:fs";
import { constants } from "node:fs";
import path from "node:path";
import { formatBytes } from "./format-units";

/**
 * Raison typée d'un refus de dossier (spec #643 §3.3), traduite en phrase fixe par le renderer
 * (lib/storage-refusal-copy). Le principal ne renvoie jamais de phrase : `reason` ne sert qu'au journal.
 * `trial-profile` et `probe-mode` sont posés par le processus principal, pas par cette validation ; `outside-home`
 * est la garde anti-traversée de praxia:storage-health.
 */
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

export interface StorageValidationResult {
  ok: boolean;
  path: string;
  reason?: string;
  code?: StorageRefusalCode;
  /** `insufficient-space` : espace libre mesuré et espace demandé, en octets. */
  availableBytes?: number;
  requiredBytes?: number;
}

export type StatfsFn = (path: string) => { bavail: number; bsize: number };

export interface StorageValidationOptions {
  minFreeBytes?: number;
  statfs?: StatfsFn;
  accessSync?: typeof accessSync;
  lstatSync?: typeof lstatSync;
  mkdirSync?: typeof mkdirSync;
  realpathSync?: typeof realpathSync;
}

// Dossiers synchronisés : iCloud Drive, Dropbox, OneDrive, Google Drive, et l'emplacement commun des services de
// fichiers de macOS récents (CloudStorage : OneDrive, Google Drive, Box…). Même liste que storage-health.
export const CLOUD_PATH_MARKERS = [
  "/Library/Mobile Documents/",
  "/iCloud Drive/",
  "/Dropbox/",
  "/Library/CloudStorage/",
  "/OneDrive/",
  "/Google Drive/",
  "/GoogleDrive/",
];

const SYNCED_REASON = "Emplacement cloud/synchronisé refusé pour le stockage confidentiel Praxia.";

export function defaultPraxiaDataRoot(userDataPath: string): string {
  // Nom de dossier historique (anti-orphelin). Le runtime AnythingLLM a été retiré ;
  // les données Praxia (praxia.db, index, pièces) restent ici.
  return path.join(userDataPath, "anythingllm");
}

export function validateStorageLocation(
  candidatePath: string,
  options: StorageValidationOptions = {},
): StorageValidationResult {
  const normalized = path.resolve(candidatePath);
  if (isCloudSyncedPath(normalized)) {
    return { ok: false, path: normalized, code: "cloud-synced", reason: SYNCED_REASON };
  }

  try {
    const mkdir = options.mkdirSync ?? mkdirSync;
    const access = options.accessSync ?? accessSync;
    const lstat = options.lstatSync ?? lstatSync;
    const realpath = options.realpathSync ?? realpathSync;
    mkdir(normalized, { recursive: true });
    if (lstat(normalized).isSymbolicLink()) {
      return {
        ok: false,
        path: normalized,
        code: "symlink",
        reason: "Le dossier de stockage ne doit pas être un alias ou lien symbolique.",
      };
    }
    const real = realpath(normalized);
    if (isCloudSyncedPath(real)) {
      return { ok: false, path: real, code: "cloud-synced", reason: SYNCED_REASON };
    }
    access(real, constants.R_OK | constants.W_OK);
    if (options.minFreeBytes !== undefined) {
      const statfs = options.statfs ?? ((target) => statfsSync(target));
      const stats = statfs(real);
      const availableBytes = stats.bavail * stats.bsize;
      if (availableBytes < options.minFreeBytes) {
        return {
          ok: false,
          path: real,
          code: "insufficient-space",
          availableBytes,
          requiredBytes: options.minFreeBytes,
          reason: `Espace disque insuffisant. Disponible: ${formatBytes(availableBytes)}. Requis: ${formatBytes(options.minFreeBytes)}.`,
        };
      }
    }
    return { ok: true, path: real };
  } catch (e) {
    // Dossier disparu entre la boîte et ici : `missing` ; création, lecture ou écriture refusée : `not-writable`.
    return {
      ok: false,
      path: normalized,
      code: (e as NodeJS.ErrnoException | null)?.code === "ENOENT" ? "missing" : "not-writable",
      reason: e instanceof Error ? e.message : "Emplacement non accessible en lecture/écriture.",
    };
  }
}

export function isCloudSyncedPath(candidatePath: string): boolean {
  return CLOUD_PATH_MARKERS.some((marker) => candidatePath.includes(marker));
}

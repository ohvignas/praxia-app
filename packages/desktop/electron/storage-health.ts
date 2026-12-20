// Santé de l'emplacement de stockage (étape Stockage de l'accueil) : espace disponible (dossier de données et
// dossier personnel), dossiers synchronisés cloud, FileVault, volumes externes. Cœur PUR (testable)
// + wrapper IO appelé par le main process. Tous les checks sont fail-open : un check de confort qui échoue est
// simplement omis (jamais de crash du wizard). L'espace NÉCESSAIRE n'est plus fixé ici : il vient du calcul
// partagé storage-requirement (affichage, bouton et validation du main).
import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { realpath, statfs } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { promisify } from "node:util";
import { isCloudSyncedPath } from "./storage-policy";

export type StorageWarningKind = "cloud-sync" | "filevault-off" | "external-volume";

export interface StorageWarning {
  kind: StorageWarningKind;
  detail: string;
}

export interface StorageHealth {
  /** Espace libre du disque qui porte le dossier de données. */
  freeBytes: number;
  /** Espace libre du disque du dossier personnel (modèle d'anonymisation) ; null = non mesuré. */
  homeFreeBytes: number | null;
  /** Dossier de données et dossier personnel sur le même disque ; null = inconnu. */
  sameVolumeAsHome: boolean | null;
  warnings: StorageWarning[];
}

export interface HealthInputs {
  path: string;
  realPath: string;
  freeBytes: number;
  /** null = check FileVault indisponible → fail-open (aucun warning). */
  fileVaultOn: boolean | null;
  homeFreeBytes?: number | null;
  sameVolumeAsHome?: boolean | null;
}

export function analyzeStorageHealth(i: HealthInputs): StorageHealth {
  const warnings: StorageWarning[] = [];
  if (isCloudSyncedPath(i.path) || isCloudSyncedPath(i.realPath)) {
    warnings.push({
      kind: "cloud-sync",
      detail:
        "Cet emplacement est synchronisé vers le cloud : vos dossiers clients quitteraient cette machine.",
    });
  }
  if (i.fileVaultOn === false) {
    warnings.push({
      kind: "filevault-off",
      detail: "Le disque de ce Mac n'est pas chiffré (FileVault désactivé).",
    });
  }
  if (i.realPath.startsWith("/Volumes/")) {
    warnings.push({
      kind: "external-volume",
      detail: "Disque externe : attention au risque de perte ou de vol du support.",
    });
  }
  return {
    freeBytes: i.freeBytes,
    homeFreeBytes: i.homeFreeBytes ?? null,
    sameVolumeAsHome: i.sameVolumeAsHome ?? null,
    warnings,
  };
}

/**
 * Garde-fou anti-traversée de chemin pour l'IPC praxia:storage-health : le
 * chemin fourni par le renderer doit être ABSOLU et contenu dans le dossier
 * personnel de l'utilisateur. Empêche un renderer compromis de sonder des
 * emplacements arbitraires (statfs/realpath) hors du home. Lève une erreur FR
 * sinon ; renvoie le chemin résolu sinon.
 */
export function assertPathWithinHome(path: string, home: string): string {
  const resolvedHome = resolve(home);
  const resolved = resolve(path);
  const withinHome = resolved === resolvedHome || resolved.startsWith(resolvedHome + sep);
  if (path !== resolved || !withinHome) {
    throw new Error("Emplacement de stockage non autorisé (hors du dossier personnel).");
  }
  return resolved;
}

/**
 * Variante typée pour l'IPC praxia:storage-health (spec #643 §3.3, §5) : le principal renvoie un code, jamais une
 * phrase. Chemin hors du dossier personnel, relatif ou non normalisé → `outside-home`.
 */
export function checkStorageHealthPath(
  path: string,
  home: string,
): { ok: true; path: string } | { ok: false; code: "outside-home" } {
  try {
    return { ok: true, path: assertPathWithinHome(path, home) };
  } catch {
    return { ok: false, code: "outside-home" };
  }
}

/** Même disque (identifiant de périphérique) ; null si l'un des deux ne se lit pas. */
export async function isSameVolume(a: string, b: string): Promise<boolean | null> {
  try {
    const [sa, sb] = await Promise.all([stat(a), stat(b)]);
    return sa.dev === sb.dev;
  } catch {
    return null;
  }
}

/** Collecte les entrées réelles (statfs, fdesetup, realpath, disque du dossier personnel) puis analyse. */
export async function getStorageHealth(path: string, home: string): Promise<StorageHealth> {
  const [free, fv, real, homeFree, same] = await Promise.all([
    statfs(path)
      .then((s) => s.bavail * s.bsize)
      .catch(() => Number.MAX_SAFE_INTEGER), // fail-open : jamais de blocage si le check échoue
    promisify(execFile)("fdesetup", ["status"])
      .then((r) => /FileVault is On/i.test(r.stdout))
      .catch(() => null),
    realpath(path).catch(() => path),
    statfs(home)
      .then((s) => s.bavail * s.bsize)
      .catch(() => null),
    isSameVolume(path, home),
  ]);
  return analyzeStorageHealth({
    path,
    realPath: real,
    freeBytes: free,
    fileVaultOn: fv,
    homeFreeBytes: homeFree,
    sameVolumeAsHome: same,
  });
}

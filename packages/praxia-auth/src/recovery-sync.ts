// Recovery cloud sync (Plan 25 — §14.4).
//
// Le RecoveryBlob est déjà chiffré localement avec la passphrase utilisateur
// (cf recovery.ts). Bubble stocke un blob OPAQUE en base64 et ne possède pas
// la passphrase — donc même piraté, le SaaS ne peut pas reconstruire la
// master-key.
//
// Sécurité :
//   - Le blob est sérialisé JSON puis base64 avant upload (formatVersion: 1)
//   - Pas d'identifiant utilisateur dans le blob lui-même
//   - L'attaque "blob fuit + passphrase faible" est mitigée par PBKDF2 256k
//     iterations (cf @praxia/storage deriveKey)
import { backupMasterKey, restoreMasterKey } from "./recovery.js";
import type { RecoveryBlob } from "./types.js";

/** Client minimal nécessaire pour le sync — sous-ensemble de BubbleHttpClient. */
export interface RecoveryBlobClient {
  storeRecoveryBlob(input: { blob_b64: string; format_version: 1 }): Promise<{ stored_at: string }>;
  getRecoveryBlob(): Promise<{ blob_b64: string; format_version: 1; stored_at: string }>;
}

export const RECOVERY_FORMAT_VERSION = 1 as const;

/** Sérialise un RecoveryBlob en base64 pour upload. */
export function encodeBlobForCloud(blob: RecoveryBlob): string {
  return Buffer.from(JSON.stringify(blob), "utf-8").toString("base64");
}

/** Décode un payload base64 cloud → RecoveryBlob. */
export function decodeBlobFromCloud(b64: string): RecoveryBlob {
  const json = Buffer.from(b64, "base64").toString("utf-8");
  const parsed = JSON.parse(json) as RecoveryBlob;
  if (parsed.version !== 1) {
    throw new Error(`[praxia-auth] unsupported cloud blob version: ${String(parsed.version)}`);
  }
  return parsed;
}

/**
 * Chiffre + upload la master-key vers Bubble.
 * @returns le stored_at retourné par Bubble (utile pour UI).
 */
export async function backupToCloud(
  masterKey: Buffer | Uint8Array,
  passphrase: string,
  client: RecoveryBlobClient,
): Promise<{ stored_at: string }> {
  const blob = backupMasterKey(masterKey, passphrase);
  const blob_b64 = encodeBlobForCloud(blob);
  return client.storeRecoveryBlob({ blob_b64, format_version: RECOVERY_FORMAT_VERSION });
}

/**
 * Télécharge le blob depuis Bubble + déchiffre avec la passphrase.
 * @throws si la passphrase est mauvaise (cf restoreMasterKey).
 */
export async function restoreFromCloud(
  passphrase: string,
  client: RecoveryBlobClient,
): Promise<{ masterKey: Buffer; createdAt: string; storedAt: string }> {
  const res = await client.getRecoveryBlob();
  if (res.format_version !== 1) {
    throw new Error(`[praxia-auth] unsupported cloud format_version: ${String(res.format_version)}`);
  }
  const blob = decodeBlobFromCloud(res.blob_b64);
  const masterKey = restoreMasterKey(blob, passphrase);
  return { masterKey, createdAt: blob.createdAt, storedAt: res.stored_at };
}

/**
 * Décision utilisateur au wizard : backup cloud ou pas ?
 * Si `false` → l'utilisateur est SEUL responsable de garder la passphrase
 * (24 mots BIP39) — Praxia ne pourra pas l'aider en cas de perte.
 */
export interface RecoveryOptInChoice {
  enableCloudBackup: boolean;
  /** Acquittement explicite que la passphrase = seul moyen de recovery. */
  acknowledgedPassphraseOnly: boolean;
}

export function validateOptIn(choice: RecoveryOptInChoice): { ok: true } | { ok: false; reason: string } {
  if (!choice.enableCloudBackup && !choice.acknowledgedPassphraseOnly) {
    return {
      ok: false,
      reason:
        "Sans backup cloud, vous DEVEZ acquitter explicitement que votre passphrase BIP39 est l'unique moyen de recovery.",
    };
  }
  return { ok: true };
}

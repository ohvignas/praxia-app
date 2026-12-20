// Recovery — backup/restore de la master-key via une passphrase BIP39.
//
// Format :
//   1. Dériver une clé KEK 32o depuis (passphrase, sel) via PBKDF2 (cf @praxia/storage)
//   2. Chiffrer la master-key avec AES-256-GCM (12o IV aléatoire)
//   3. Stocker { version, salt, iv, cipher+tag } sous forme RecoveryBlob (JSON)
//
// Le blob peut être :
//   - uploadé chez Bubble (chiffré, opaque pour le SaaS) pour cross-device
//   - imprimé en QR code pour conservation physique
//   - téléchargé localement comme fichier
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { deriveKey, generateSalt } from "@praxia/storage";

import type { RecoveryBlob } from "./types.js";
import { mnemonicToMasterKey } from "./bip39.js";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const GCM_TAG_LENGTH = 16;

/**
 * Crée un backup chiffré de la master-key.
 *
 * @param masterKey clé 32 octets à protéger
 * @param passphrase phrase de protection (peut être la BIP39 elle-même,
 *                   ou une passphrase utilisateur séparée)
 * @returns blob JSON sérialisable
 */
export function backupMasterKey(
  masterKey: Buffer | Uint8Array,
  passphrase: string,
): RecoveryBlob {
  if (masterKey.length !== 32) {
    throw new Error("[praxia-auth] masterKey must be 32 bytes");
  }
  const salt = generateSalt();
  const kek = deriveKey(passphrase, salt);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, kek, iv, { authTagLength: GCM_TAG_LENGTH });
  const enc = Buffer.concat([cipher.update(Buffer.from(masterKey)), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    version: 1,
    saltB64: salt.toString("base64"),
    ivB64: iv.toString("base64"),
    cipherB64: Buffer.concat([enc, tag]).toString("base64"),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Restore la master-key depuis un blob.
 *
 * @throws si la passphrase est mauvaise (GCM tag check fail → "Unsupported state").
 */
export function restoreMasterKey(blob: RecoveryBlob, passphrase: string): Buffer {
  if (blob.version !== 1) {
    throw new Error(`[praxia-auth] unsupported blob version: ${String(blob.version)}`);
  }
  const salt = Buffer.from(blob.saltB64, "base64");
  const iv = Buffer.from(blob.ivB64, "base64");
  const cipherWithTag = Buffer.from(blob.cipherB64, "base64");
  const cipher = cipherWithTag.subarray(0, cipherWithTag.length - GCM_TAG_LENGTH);
  const tag = cipherWithTag.subarray(cipherWithTag.length - GCM_TAG_LENGTH);

  const kek = deriveKey(passphrase, salt);
  const decipher = createDecipheriv(ALGORITHM, kek, iv, { authTagLength: GCM_TAG_LENGTH });
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(cipher), decipher.final()]);
  } catch {
    throw new Error("[praxia-auth] wrong passphrase or corrupted blob");
  }
}

/**
 * Shortcut : backup d'une master-key directement via une mnemonic BIP39.
 * La master-key est dérivée de la mnemonic puis re-chiffrée pour le blob.
 *
 * NB : en pratique, on stocke généralement masterKey indépendamment de la
 * mnemonic. Cette fonction est utile pour les tests de bout en bout.
 */
export function backupFromMnemonic(mnemonic: string, protectionPassphrase: string): RecoveryBlob {
  const masterKey = mnemonicToMasterKey(mnemonic);
  return backupMasterKey(masterKey, protectionPassphrase);
}

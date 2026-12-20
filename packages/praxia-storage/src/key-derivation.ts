// Dérivation de clé SQLCipher — PBKDF2 SHA-256.
//
// Paramètres choisis :
//   - 256_000 itérations : aligné OWASP 2025 (≥600k pour password hashing,
//     mais ici on dérive depuis une clé déjà aléatoire stockée dans le
//     Keychain OS — coût plus modéré acceptable).
//   - Sel de 16 octets par device, généré une fois et stocké aux côtés
//     de la DB.
//   - Sortie 32 octets (256 bits) → clé AES-256 directe pour SQLCipher.
import { pbkdf2Sync, randomBytes } from "node:crypto";

const ITERATIONS = 256_000;
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const DIGEST = "sha256";

/** Génère un sel cryptographiquement sûr de 16 octets. */
export function generateSalt(): Buffer {
  return randomBytes(SALT_LENGTH);
}

/**
 * Dérive une clé de 32 octets depuis une passphrase + sel.
 *
 * @param passphrase chaîne arbitraire (BIP39 mnemonic, password OS, etc.)
 * @param salt sel binaire (16 octets recommandés)
 * @returns clé 32 octets prête pour SQLCipher
 */
export function deriveKey(passphrase: string, salt: Buffer | Uint8Array): Buffer {
  if (!passphrase || passphrase.length === 0) {
    throw new Error("[praxia-storage] passphrase must be a non-empty string");
  }
  if (salt.length < SALT_LENGTH) {
    throw new Error(
      `[praxia-storage] salt must be at least ${SALT_LENGTH} bytes, got ${salt.length}`,
    );
  }
  return pbkdf2Sync(passphrase, Buffer.from(salt), ITERATIONS, KEY_LENGTH, DIGEST);
}

/**
 * Encode une clé binaire en hex (64 caractères) — destiné à `PRAGMA hexkey`
 * de SQLCipher qui prend une string hex sans guillemets ni préfixe.
 */
export function formatKeyForPragma(key: Buffer | Uint8Array): string {
  return Buffer.from(key).toString("hex");
}

/** Constantes exposées pour tests + audit. */
export const KEY_DERIVATION_PARAMS = {
  iterations: ITERATIONS,
  keyLength: KEY_LENGTH,
  saltLength: SALT_LENGTH,
  digest: DIGEST,
} as const;

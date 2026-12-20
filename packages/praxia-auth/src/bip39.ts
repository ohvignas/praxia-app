// BIP39 — passphrase mnemonic 24 mots pour recovery.
//
// 256 bits d'entropie → 24 mots → assez pour dériver une clé maître robuste.
import { generateMnemonic as bip39Generate, mnemonicToSeedSync, validateMnemonic } from "bip39";

const ENTROPY_BITS = 256; // = 24 mots

/**
 * Génère une passphrase BIP39 de 24 mots (256 bits d'entropie).
 *
 * @returns string de 24 mots séparés par un espace
 */
export function generateMnemonic(): string {
  return bip39Generate(ENTROPY_BITS);
}

/**
 * Valide qu'une string est une passphrase BIP39 correcte :
 *   - nombre de mots valide (12, 15, 18, 21 ou 24)
 *   - tous les mots appartiennent à la wordlist
 *   - checksum BIP39 OK
 */
export function isValidMnemonic(mnemonic: string): boolean {
  return validateMnemonic(mnemonic.trim());
}

/**
 * Dérive une "seed" de 64 octets depuis la mnemonic via PBKDF2 SHA-512
 * (algorithme officiel BIP39). Utilisé comme matière pour dériver les clés.
 *
 * @param mnemonic 12 / 24 mots BIP39
 * @param passphrase passphrase additionnelle optionnelle (BIP39 standard)
 */
export function mnemonicToSeed(mnemonic: string, passphrase = ""): Buffer {
  if (!isValidMnemonic(mnemonic)) {
    throw new Error("[praxia-auth] invalid BIP39 mnemonic");
  }
  return mnemonicToSeedSync(mnemonic, passphrase);
}

/**
 * Extrait une clé 32 octets (AES-256) déterministe depuis la mnemonic.
 * Première moitié de la seed BIP39.
 */
export function mnemonicToMasterKey(mnemonic: string): Buffer {
  return mnemonicToSeed(mnemonic).subarray(0, 32);
}

export { ENTROPY_BITS };

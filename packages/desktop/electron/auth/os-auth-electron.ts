// Vraie implémentation Electron du provider OS auth (Plan 2 — Phase 2).
//
// `safeStorage` chiffre via la clé du trousseau lié à la session OS (Keychain
// macOS / DPAPI Windows / libsecret Linux). `promptTouchID` ajoute la
// vérification biométrique macOS au moment du déverrouillage.
import { systemPreferences } from "electron";

import type { AuthOsProvider } from "@praxia/auth";

import { guardedSafeStorage } from "../safe-storage-guard";

export class ElectronAuthOsProvider implements AuthOsProvider {
  isAvailable(): Promise<boolean> {
    return Promise.resolve(guardedSafeStorage.isEncryptionAvailable());
  }

  // Refus de la garde (mode sonde) rendu en rejet, jamais en exception synchrone.
  encrypt(data: Buffer): Promise<Buffer> {
    return Promise.resolve().then(() => guardedSafeStorage.encryptString(data.toString("base64")));
  }

  decrypt(blob: Buffer): Promise<Buffer> {
    return Promise.resolve().then(() => Buffer.from(guardedSafeStorage.decryptString(blob), "base64"));
  }
}

/**
 * Touch ID n'a pas confirmé l'identité : fenêtre refermée, mot de passe préféré, essais épuisés. Electron ne rend
 * que le texte localisé de macOS, sans code : on ne l'interprète pas, tout refus de `promptTouchID` devient cette
 * erreur, et le texte d'origine reste dans `cause` (jamais affiché).
 */
export class TouchIdNotConfirmedError extends Error {
  readonly code = "touch_id_canceled";

  constructor(cause: unknown) {
    super("Touch ID n'a pas confirmé l'identité.", { cause });
    this.name = "TouchIdNotConfirmedError";
  }
}

/**
 * Exige une vérification Touch ID avant de déchiffrer la clé maître.
 * No-op hors macOS ou si la biométrie est indisponible (le binding
 * `safeStorage` à la session OS reste la garantie de base).
 * Lève `TouchIdNotConfirmedError` si l'utilisateur annule / échoue.
 */
export async function requireTouchId(reason: string): Promise<void> {
  if (process.platform === "darwin" && systemPreferences.canPromptTouchID()) {
    try {
      await systemPreferences.promptTouchID(reason);
    } catch (err) {
      throw new TouchIdNotConfirmedError(err);
    }
  }
}

/** Résultat transmis à l'écran de verrouillage : l'annulation de Touch ID est un code, pas une erreur à lire. */
export type UnlockResult = { ready: true } | { ready: false; canceled: true };

export async function unlessTouchIdCanceled(run: () => Promise<{ ready: true }>): Promise<UnlockResult> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof TouchIdNotConfirmedError) return { ready: false, canceled: true };
    throw err;
  }
}

// Seul point d'accès à Electron `safeStorage` dans le processus principal (licence, clé de la base, coffre…).
//
// Mode sonde (cf. probe-mode.ts) : `main.ts` verrouille cette garde avant tout. Verrouillée, elle se dit
// « indisponible » et refuse de chiffrer ou de déchiffrer SANS jamais appeler `safeStorage` : aucune lecture de
// l'élément « @praxia/desktop Safe Storage » du vrai Trousseau, même si Chromium n'honorait pas `use-mock-keychain`.
// Le verrou est à sens unique (aucune fonction pour le lever).
//
// Ne couvre PAS le chiffrement des cookies de Chromium, qui lit le Trousseau sans passer par `safeStorage` : là, seul
// `use-mock-keychain` protège ; à vérifier sur un compte macOS de test (docs/TO-TEST-ON-REBUILD.md).
import { safeStorage } from "electron";

let locked = false;

const refusal = (what: string) => new Error(`Mode sonde : ${what} refusé (Trousseau jamais consulté).`);

/** Verrouille définitivement l'accès à `safeStorage` (mode sonde). */
export function lockSafeStorageForProbe(): void {
  locked = true;
}

export function isSafeStorageLocked(): boolean {
  return locked;
}

/** Même interface que les trois méthodes de `safeStorage` utilisées ici, garde comprise. */
export const guardedSafeStorage = {
  isEncryptionAvailable(): boolean {
    if (locked) return false;
    return safeStorage.isEncryptionAvailable();
  },
  encryptString(plain: string): Buffer {
    if (locked) throw refusal("le chiffrement");
    return safeStorage.encryptString(plain);
  },
  decryptString(blob: Buffer): string {
    if (locked) throw refusal("le déchiffrement");
    return safeStorage.decryptString(blob);
  },
};

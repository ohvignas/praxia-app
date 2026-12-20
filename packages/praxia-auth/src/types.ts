// Types publics du module @praxia/auth.

/** Provider d'authentification OS (Touch ID, Windows Hello). */
export interface AuthOsProvider {
  /** Vérifie si l'OS supporte le bind biométrique (Touch ID, Hello). */
  isAvailable(): Promise<boolean>;
  /** Chiffre `data` via la clé biométrique de l'OS. */
  encrypt(data: Buffer): Promise<Buffer>;
  /** Déchiffre. Lève si l'utilisateur refuse / annule la biométrie. */
  decrypt(blob: Buffer): Promise<Buffer>;
}

export interface RecoveryBlob {
  /** 1 = format actuel. Permet une future migration. */
  version: 1;
  /** Sel base64 (16 octets). */
  saltB64: string;
  /** IV / nonce base64 (12 octets pour AES-GCM). */
  ivB64: string;
  /** Cipher + tag GCM base64. */
  cipherB64: string;
  /** Timestamp ISO de création du backup. */
  createdAt: string;
}

export interface IdleLockOptions {
  /** Durée d'inactivité avant lock, en millisecondes. Défaut : 15 min. */
  idleMs?: number;
  /** Callback appelé au lock (effacer clé maître mémoire, etc.). */
  onLock: () => void;
  /** Callback appelé au reset (activité détectée). */
  onActivity?: () => void;
}

export type LockState = "unlocked" | "locked" | "throttled";

export interface UnlockThrottleOptions {
  /** Nombre d'échecs tolérés avant throttle. Défaut 5. */
  maxFailures?: number;
  /** Durée du throttle en ms. Défaut 1 h. */
  throttleMs?: number;
}

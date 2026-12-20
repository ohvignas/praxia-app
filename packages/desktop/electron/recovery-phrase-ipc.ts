// Phrase de récupération côté processus principal : canaux IPC et presse-papiers.
//
// SÉCURITÉ : la phrase n'est jamais journalisée. Le renderer ne transmet jamais la phrase à copier : le principal la
// lit lui-même (phrase en attente). Le presse-papiers passe par le module `clipboard` d'Electron (le renderer n'a
// pas le droit de le relire), et la phrase est effacée à 60 s, ou à la fermeture, si elle y est encore.
// Sans dépendance à Electron : le presse-papiers et les opérations sont injectés (testable hors Electron).
import { createHash } from "node:crypto";

import type { RecoveryPhraseStatus } from "./auth/db-key";
import type { SecureIpc } from "./ipc-guard";

export const RECOVERY_CLIPBOARD_CLEAR_MS = 60_000;

export interface ClipboardLike {
  writeText(text: string): void;
  readText(): string;
  clear(): void;
}

export interface RecoveryClipboard {
  /** Copie la phrase en attente ; `copied: false` s'il n'y en a pas. */
  copy(): Promise<{ copied: boolean }>;
  /** Efface la phrase du presse-papiers si elle y est encore (fermeture de l'app) ; annule le minuteur. */
  clearIfStillCopied(): void;
}

function digest(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function createRecoveryClipboard(input: {
  clipboard: ClipboardLike;
  readPhrase: () => Promise<string | null>;
  delayMs?: number;
}): RecoveryClipboard {
  const delayMs = input.delayMs ?? RECOVERY_CLIPBOARD_CLEAR_MS;
  // Empreinte seulement : la phrase elle-même n'est pas gardée en mémoire après la copie.
  let copiedDigest: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearIfStillCopied = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (copiedDigest === null) return;
    // On n'efface jamais ce que l'avocat a copié d'autre entre-temps.
    if (digest(input.clipboard.readText()) === copiedDigest) input.clipboard.clear();
    copiedDigest = null;
  };

  return {
    async copy() {
      const phrase = await input.readPhrase();
      if (!phrase) return { copied: false };
      input.clipboard.writeText(phrase);
      copiedDigest = digest(phrase);
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(clearIfStillCopied, delayMs);
      return { copied: true };
    },
    clearIfStillCopied,
  };
}

export interface RecoveryPhraseIpcDeps {
  readPending(): Promise<string | null>;
  status(): Promise<RecoveryPhraseStatus>;
  /** Seul appel qui efface la phrase : l'avocat a confirmé l'avoir notée. */
  confirm(): Promise<void>;
  /** Profil ancien : prise d'acte que la phrase n'est plus affichable (jamais une confirmation). */
  acknowledgeUnavailable(): Promise<void>;
  clipboard: RecoveryClipboard;
}

export function registerRecoveryPhraseIpc(ipc: Pick<SecureIpc, "handle">, deps: RecoveryPhraseIpcDeps): void {
  // Lecture répétable tant qu'elle n'est pas confirmée. SÉCURITÉ : ne jamais journaliser la valeur retournée.
  ipc.handle("praxia:get-setup-mnemonic", () => deps.readPending());
  // État seul, sans la phrase : l'accueil s'impose tant qu'une phrase attend sa confirmation.
  ipc.handle("praxia:get-setup-mnemonic-status", () => deps.status());
  ipc.handle("praxia:ack-setup-mnemonic", () => deps.confirm());
  ipc.handle("praxia:ack-recovery-unavailable", () => deps.acknowledgeUnavailable());
  // Aucun argument lu : le texte copié est toujours la phrase en attente, lue par le principal.
  ipc.handle("praxia:copy-setup-mnemonic", () => deps.clipboard.copy());
}

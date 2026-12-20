// Mode sonde (--praxia-probe-user-data, cf. probe-mode.ts) : la sonde de sortie lance l'app SIGNÉE sur un dossier
// jetable et attend seulement que l'écran se charge. Aucun canal capable de réseau, d'ouverture externe ou d'écriture
// ne doit y fonctionner. Règle : refus par défaut, appliqué une fois au niveau de `secureIpc` (main.ts), plutôt qu'au
// cas par cas dans chaque handler (un futur canal non gardé serait un trou silencieux).
import type { SecureIpc } from "./ipc-guard";

/**
 * Canaux servis en sonde, chacun avec sa justification : AUCUN. En sonde, OnboardingGate bloque tout l'arbre du
 * renderer, aucun canal n'est atteint ; tout refuser est strictement plus sûr. Toute entrée future doit prouver par un
 * test qu'elle est une lecture pure : ni réseau, ni écriture, ni Trousseau, ni ouverture externe.
 */
export const PROBE_ALLOWED_CHANNELS: Readonly<Record<string, string>> = Object.freeze({});

/**
 * `setWindowOpenHandler` (main.ts) : faut-il ouvrir `url` dans le navigateur système ? Jamais en sonde ; sinon, seuls
 * les liens `https:` (http:, file:, app:, javascript:, … refusés). La fenêtre demandée est refusée dans tous les cas.
 */
export function windowOpenOpensExternally(url: string, probe: boolean): boolean {
  if (probe) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Hors sonde : renvoie `ipc` tel quel. En sonde : `handle` d'un canal non autorisé enregistre un handler qui lève
 * « Mode sonde : canal X refusé » (le renderer reçoit un refus clair, pas « aucun handler ») ; `on` d'un canal non
 * autorisé n'est pas enregistré.
 */
export function guardIpcForProbe(ipc: SecureIpc, probe: boolean): SecureIpc {
  if (!probe) return ipc;
  const allowed = (channel: string) => Object.prototype.hasOwnProperty.call(PROBE_ALLOWED_CHANNELS, channel);
  return {
    handle(channel, handler) {
      if (allowed(channel)) {
        ipc.handle(channel, handler);
        return;
      }
      ipc.handle(channel, () => {
        throw new Error(`Mode sonde : canal ${channel} refusé`);
      });
    },
    on(channel, handler) {
      if (allowed(channel)) ipc.on(channel, handler);
    },
  };
}

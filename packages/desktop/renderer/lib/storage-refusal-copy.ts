// Refus d'emplacement du processus principal → une phrase fixe pour l'avocat (spec #643 §3.3). Le principal ne
// renvoie qu'un code ; la raison technique est dans son journal. Codes : electron/storage-policy.ts.
import type { StorageRefusalCode } from "../praxia-bridge.d";
import { formatBytes } from "../../electron/format-units";

const FALLBACK = "Ce dossier ne peut pas accueillir les données de Praxia. Choisissez-en un autre.";

/** Phrases exactes de la spec #643 §7.2. */
export function storageRefusalMessage(r: { code: StorageRefusalCode; availableBytes?: number; requiredBytes?: number }): string {
  switch (r.code) {
    case "trial-profile":
      return "Mode essai : choisissez un dossier situé dans la copie d'essai.";
    case "probe-mode":
      return "Mode sonde : le choix du stockage est désactivé.";
    case "insufficient-space":
      return r.availableBytes !== undefined && r.requiredBytes !== undefined
        ? `Il n'y a pas assez de place sur ce disque : ${formatBytes(r.availableBytes, { round: "down" })} libres, ${formatBytes(
            r.requiredBytes,
            { round: "up" },
          )} nécessaires.`
        : "Il n'y a pas assez de place sur ce disque.";
    case "not-writable":
      return "Praxia ne peut pas écrire dans ce dossier. Choisissez un dossier dont vous êtes propriétaire.";
    case "cloud-synced":
      return "Ce dossier est synchronisé avec un service en ligne (iCloud, Dropbox, OneDrive, Google Drive) : vos dossiers clients quitteraient ce Mac. Choisissez un dossier local.";
    case "symlink":
      return "Ce dossier est un alias ou un lien symbolique. Choisissez le dossier réel.";
    case "outside-home":
      return "Choisissez un dossier situé dans votre dossier personnel.";
    case "missing":
      return "Ce dossier n'existe plus. Choisissez-en un autre.";
    default:
      return FALLBACK;
  }
}

// Garde-fou de version de macOS pour l'IA embarquée. Helpers PURS (aucun import Electron) : testables en node.
//
// L'app se lance sur macOS 12 et 13, mais le moteur d'IA embarqué (Ollama et sa bibliothèque MLX) exige macOS 14.
// Sans ce garde-fou, l'utilisateur ne voit qu'un échec de démarrage sans explication. Ici : un message clair avant
// de démarrer les services locaux. Une version illisible n'est jamais bloquante (pas de faux refus).

export const EMBEDDED_AI_MIN_MACOS_MAJOR = 14;
export const EMBEDDED_AI_MIN_MACOS_NAME = "macOS 14 (Sonoma)";

export type EmbeddedAiSupport =
  | { supported: true }
  | { supported: false; systemVersion: string; requiredMajor: number };

/** `systemVersion` : valeur de `process.getSystemVersion()` (ex. « 13.6.1 »). */
export function embeddedAiSupport(o: { platform: string; systemVersion: string | null | undefined }): EmbeddedAiSupport {
  if (o.platform !== "darwin") return { supported: true };
  // « 13 », « 13.6 », « 13.6.1 » : chaque partie est un petit entier ; toute autre forme est jugée illisible.
  const parts = (o.systemVersion ?? "").trim().split(".");
  if (parts.length > 4 || !parts.every((part) => /^\d{1,4}$/.test(part))) return { supported: true };
  const major = Number(parts[0]);
  if (major >= EMBEDDED_AI_MIN_MACOS_MAJOR) return { supported: true };
  return { supported: false, systemVersion: (o.systemVersion ?? "").trim(), requiredMajor: EMBEDDED_AI_MIN_MACOS_MAJOR };
}

export interface EmbeddedAiWarningDialog {
  type: "warning";
  title: string;
  message: string;
  detail: string;
  buttons: [string, string];
  defaultId: 0;
  cancelId: 0;
}

/** Bouton 0 : quitter (défaut, aussi la touche Échap). Bouton 1 : tenter le démarrage malgré tout. */
export const EMBEDDED_AI_WARNING_CONTINUE = 1;

export function embeddedAiWarningDialog(systemVersion: string): EmbeddedAiWarningDialog {
  return {
    type: "warning",
    title: "Praxia : version de macOS trop ancienne",
    message: `Ce Mac utilise macOS ${systemVersion}. L'IA embarquée de Praxia exige ${EMBEDDED_AI_MIN_MACOS_NAME} ou une version plus récente.`,
    detail:
      "Sur cette version de macOS, le moteur d'IA local ne démarre pas : Praxia ne pourra pas s'ouvrir normalement.\n\n" +
      "Pour utiliser Praxia, mettez macOS à jour : menu Pomme › Réglages Système › Général › Mise à jour de logiciels.\n\n" +
      "Vos dossiers et vos données ne sont pas modifiés.",
    buttons: ["Quitter Praxia", "Essayer quand même"],
    defaultId: 0,
    cancelId: 0,
  };
}

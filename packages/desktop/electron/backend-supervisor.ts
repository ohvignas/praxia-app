// Supervision du backend local : que faire quand son process sort ?
// - arrêt volontaire (verrou, réglages, quit) → rien ;
// - mort inattendue → relance auto bornée, backoff exponentiel 1 s → 16 s ;
// - relances épuisées → abandon ET message à l'utilisateur (avant : échec muet,
//   l'UI restait vivante mais chaque écran affichait « indisponible »).

export const MAX_BACKEND_CRASH_RESTARTS = 5;

export type BackendExitDecision =
  | { kind: "ignore" }
  | { kind: "restart"; delayMs: number }
  | { kind: "give-up" };

export function decideBackendExit(input: {
  unexpected: boolean;
  restartsSoFar: number;
  /** Le serveur a signalé un échec de migration : le relancer recommencerait la sauvegarde ; la boîte de démarrage l'affiche. */
  migrationFailed?: boolean;
}): BackendExitDecision {
  if (!input.unexpected || input.migrationFailed === true) return { kind: "ignore" };
  if (input.restartsSoFar >= MAX_BACKEND_CRASH_RESTARTS) return { kind: "give-up" };
  return { kind: "restart", delayMs: 1000 * 2 ** input.restartsSoFar };
}

/** Boîte affichée quand le moteur ne repart pas tout seul. Bouton 0 = relancer. */
export const BACKEND_DOWN_DIALOG = {
  type: "warning" as const,
  buttons: ["Relancer le moteur", "Plus tard"],
  defaultId: 0,
  cancelId: 1,
  message: "Le moteur de Praxia s'est arrêté et ne redémarre pas tout seul.",
  detail:
    "Les écrans afficheront « indisponible » tant qu'il est arrêté. Vos dossiers ne sont pas perdus. " +
    "Cliquez sur « Relancer le moteur » ; si le problème revient, quittez puis rouvrez Praxia.",
};

export type BackendDownPromptResult = "skipped" | "later" | "restarted" | "failed";

let backendDownPromptOpen = false;

/**
 * Boîte « moteur arrêté » + relance, sans les pièges de la version naïve :
 * - jamais deux boîtes empilées ;
 * - rien pendant un quit ni après un verrou (clé de base effacée) : relancer
 *   y serait soit un backend orphelin, soit un échec muet ;
 * - re-vérifie tout APRÈS la réponse (l'utilisateur a pu quitter ou verrouiller
 *   pendant que la boîte était ouverte, ou un autre chemin a relancé) ;
 * - le compteur de relances n'est remis à zéro qu'une fois le moteur sain.
 */
export async function runBackendDownPrompt(deps: {
  isQuitting: () => boolean;
  hasDbKey: () => boolean;
  isBackendRunning: () => boolean;
  showDialog: () => Promise<number>;
  start: () => Promise<boolean>;
  waitHealthy: () => Promise<boolean>;
  resetRestarts: () => void;
}): Promise<BackendDownPromptResult> {
  const blocked = () => deps.isQuitting() || !deps.hasDbKey() || deps.isBackendRunning();
  if (backendDownPromptOpen || blocked()) return "skipped";
  backendDownPromptOpen = true;
  let response: number;
  try {
    response = await deps.showDialog();
  } finally {
    backendDownPromptOpen = false;
  }
  if (response !== 0) return "later";
  if (blocked()) return "skipped";
  if (!(await deps.start()) || !(await deps.waitHealthy())) return "failed";
  deps.resetRestarts();
  return "restarted";
}

/** Relance demandée mais le moteur ne répond toujours pas. */
export const BACKEND_RESTART_FAILED_DIALOG = {
  type: "error" as const,
  buttons: ["OK"],
  message: "Le moteur de Praxia ne redémarre pas.",
  detail: "Quittez Praxia (⌘Q) puis rouvrez-la. Vos dossiers ne sont pas perdus.",
};

/** Attente maximale de la fermeture du canal après « exit » : au-delà, on décide quand même. */
export const IPC_DRAIN_TIMEOUT_MS = 2_000;

/**
 * « exit » peut précéder les derniers messages IPC du serveur (échec de migration, demande d'accord) : décider
 * de la relance auto avant eux relancerait une migration. On attend la fermeture du canal, qui suit tous les
 * messages, au plus `IPC_DRAIN_TIMEOUT_MS` (un canal qui ne se fermerait pas ne doit pas bloquer la relance).
 * Une seule décision dans tous les cas.
 */
export function afterIpcDrained(
  child: {
    connected: boolean;
    once(event: "disconnect", listener: () => void): unknown;
    removeListener(event: "disconnect", listener: () => void): unknown;
  },
  decide: () => void,
): void {
  if (!child.connected) {
    decide();
    return;
  }
  let done = false;
  const once = (): void => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    child.removeListener("disconnect", once);
    decide();
  };
  const timer = setTimeout(once, IPC_DRAIN_TIMEOUT_MS);
  timer.unref?.();
  child.once("disconnect", once);
}

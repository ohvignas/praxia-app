// Démarrage des services locaux avec reprise : au premier lancement (Gatekeeper,
// migration de la base, premier spawn d'Ollama) le backend peut dépasser 15 s.
// Plutôt que de fermer l'app sur une boîte d'erreur, on réessaie une fois tout
// seul avec une attente plus longue, puis on laisse l'utilisateur choisir
// « Réessayer » ou « Quitter ».

const HEALTH_TIMEOUTS_MS = [15_000, 30_000, 60_000] as const;
const AUTO_RETRIES = 1;

/** Attente de /health pour la tentative `attempt` (0 = premier essai). */
export function backendHealthTimeoutMs(attempt: number): number {
  return HEALTH_TIMEOUTS_MS[Math.min(attempt, HEALTH_TIMEOUTS_MS.length - 1)] ?? 60_000;
}

/** Échec d'un service local (Ollama, backend, /health) : réessayer peut aider.
 *  Les erreurs d'authentification ou de clé (Touch ID annulé) n'en sont pas. */
export class BootServiceError extends Error {
  override name = "BootServiceError";
}

export function isRetriableBootError(error: unknown): boolean {
  return error instanceof BootServiceError;
}

export type BootRetryResult =
  | { ok: true }
  | { ok: false; error: unknown; reason: "fatal" | "user-quit" };

export async function runBootWithRetry(input: {
  run: (attempt: number) => Promise<void>;
  /** Demande à l'utilisateur s'il veut réessayer. true = relancer. */
  askRetry: (error: unknown, attempt: number) => Promise<boolean>;
  isRetriable?: (error: unknown) => boolean;
}): Promise<BootRetryResult> {
  for (let attempt = 0; ; attempt++) {
    try {
      await input.run(attempt);
      return { ok: true };
    } catch (error) {
      if (input.isRetriable && !input.isRetriable(error)) return { ok: false, error, reason: "fatal" };
      if (attempt < AUTO_RETRIES) continue;
      if (!(await input.askRetry(error, attempt))) return { ok: false, error, reason: "user-quit" };
    }
  }
}

export function startupRetryDialogOptions(detail: string) {
  return {
    type: "error" as const,
    title: "Praxia",
    message: "Praxia n'a pas pu démarrer ses services locaux.",
    detail: `${detail}\n\nVous pouvez réessayer : le premier démarrage peut être plus long.`,
    buttons: ["Réessayer", "Quitter"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
}

// Restauration de la clé par la phrase, et démarrage des services par l'accueil, côté processus principal.
// Dépendances injectées (testable hors Electron). Règle : une clé restaurée (« non prouvée ») n'est retirée que
// si la base l'a réellement refusée (`DbKeyRejectedError`). Touch ID annulé, moteur en panne, /health trop lent :
// la clé reste, l'avocat peut réessayer.
import { RestoreRequiredError, RESTORE_REQUIRED, SaltMissingError } from "./auth/db-key";

/** La base existante a refusé la clé remise au serveur (signal « open-failed » du serveur). */
export class DbKeyRejectedError extends Error {
  readonly code = "db_key_rejected";
  constructor() {
    super("La base Praxia ne s'ouvre pas avec cette clé.");
    this.name = "DbKeyRejectedError";
  }
}

/**
 * `opened` : base ouverte avec la clé restaurée ; `restored` : clé écrite, services laissés à l'accueil (charte non
 * finalisée) ; `not_opened` : la base a refusé la clé, retirée ; `services_failed` : services pas démarrés pour une
 * autre raison, clé gardée (non prouvée) ; `salt_missing` : sel de la base introuvable, rien d'écrit.
 */
export type RestoreOutcome = "opened" | "restored" | "not_opened" | "services_failed" | "salt_missing";

export interface RestoreFlowDeps {
  /** Arrête le serveur et oublie la clé en mémoire. */
  stopServices(): Promise<void>;
  /** Réécrit la clé maître depuis la phrase (marqueur « non prouvée »). Lève `SaltMissingError` sans sel. */
  restoreKey(mnemonic: string): Promise<void>;
  /** Charte finalisée : les services peuvent démarrer hors accueil. */
  startAllowed(): Promise<boolean>;
  startServices(): Promise<unknown>;
  isRestoreUnverified(): Promise<boolean>;
  /** Retire la clé restaurée non prouvée (l'écran de restauration revient). */
  forgetUnverified(): Promise<void>;
  /** Journal : jamais la phrase ni la clé. */
  log(line: string): void;
}

function describe(err: unknown): string {
  return err instanceof Error ? `${err.name}: ${err.message}` : String(err);
}

export async function restoreAndStart(mnemonic: string, deps: RestoreFlowDeps): Promise<RestoreOutcome> {
  await deps.stopServices();
  try {
    await deps.restoreKey(mnemonic);
  } catch (err) {
    if (err instanceof SaltMissingError) {
      deps.log("[restore] sel de la base introuvable : restauration refusée, rien d'écrit\n");
      return "salt_missing";
    }
    throw err;
  }
  if (!(await deps.startAllowed())) return "restored";
  try {
    await deps.startServices();
    return "opened";
  } catch (err) {
    await deps.stopServices();
    if (err instanceof DbKeyRejectedError) {
      deps.log("[restore] la base a refusé la clé restaurée : clé retirée\n");
      await deps.forgetUnverified();
      return "not_opened";
    }
    deps.log(`[restore] services non démarrés, clé restaurée gardée : ${describe(err)}\n`);
    return "services_failed";
  }
}

/**
 * `praxia:start-local-services` (accueil). Base sans clé : `restore_required`. Clé restaurée non prouvée que la base
 * refuse (phrase d'un autre coffre) : clé retirée, `restore_required` (l'écran de restauration revient, pas de boucle
 * « Réessayer »). Tout autre échec remonte (« Réessayer » de l'accueil), clé gardée.
 */
export async function startForOnboarding<T>(
  deps: Pick<RestoreFlowDeps, "stopServices" | "isRestoreUnverified" | "forgetUnverified" | "log"> & { startServices(): Promise<T> },
): Promise<T | { ready: false; reason: typeof RESTORE_REQUIRED }> {
  try {
    return await deps.startServices();
  } catch (err) {
    if (err instanceof RestoreRequiredError) return { ready: false, reason: RESTORE_REQUIRED };
    if (err instanceof DbKeyRejectedError && (await deps.isRestoreUnverified())) {
      await deps.stopServices();
      deps.log("[startup] la base a refusé la clé restaurée : clé retirée, restauration proposée\n");
      await deps.forgetUnverified();
      return { ready: false, reason: RESTORE_REQUIRED };
    }
    throw err;
  }
}

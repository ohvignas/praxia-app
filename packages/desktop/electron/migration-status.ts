// État d'une migration de base signalé par le serveur (processus fils, canal IPC). Une grosse base met plus que la
// première attente de /health à être sauvegardée puis migrée : le processus principal ne doit pas l'arrêter pendant
// ce temps (un arrêt laisserait une copie partielle). En cas d'échec, le serveur fournit le message destiné à
// l'avocat, que le principal affiche. Données simples uniquement ; toute autre forme est ignorée.

/** Même valeur que `MIGRATION_STATUS_MESSAGE` côté serveur (`packages/server/src/persistence/migration-backup.ts`). */
export const MIGRATION_STATUS_MESSAGE = "praxia:migration-status";

/** Attente maximale de /health, comptée depuis le début de la migration (base de plusieurs Go sur disque lent). */
export const MIGRATION_WAIT_CAP_MS = 30 * 60_000;

/** Après une migration finie, le serveur a encore à démarrer : au moins ce délai avant d'abandonner l'attente. */
export const MIGRATION_DONE_GRACE_MS = 15_000;

/** Serveur arrêté (tué, plantage) pendant la sauvegarde ou la migration : message pour l'avocat. */
export const MIGRATION_INTERRUPTED_MESSAGE =
  "La mise à jour de vos données a été interrompue : le moteur de Praxia s'est arrêté pendant l'opération. " +
  "Ne supprimez rien : une copie de sauvegarde de vos données est conservée à côté de votre base. " +
  "Relancez Praxia ; si le problème persiste, contactez le support en indiquant ce message.";

/** Build d'essai sur la vraie base : passage de version pour lequel le serveur attend l'accord explicite. */
export interface MigrationConsentRequest {
  fromVersion: number;
  toVersion: number;
}

export interface MigrationStatus {
  handle(raw: unknown): void;
  /** Demande d'accord du serveur (build d'essai sur la vraie base), sinon null. Rien n'a été modifié. */
  consentRequest(): MigrationConsentRequest | null;
  inProgress(): boolean;
  /** Instant (Date.now) du début de la migration en cours, sinon null. */
  startedAt(): number | null;
  /** Instant de la fin (« done ») de la dernière migration, sinon null. */
  finishedAt(): number | null;
  /** Le serveur s'est arrêté : une migration en cours devient un échec (l'attente de /health s'arrête). */
  markBackendExited(): void;
  /** Message pour l'avocat si la migration a échoué, sinon null. */
  failure(): string | null;
  /** La base existante a refusé la clé remise au serveur (« open-failed ») : rien n'a été modifié. */
  keyRejected(): boolean;
  reset(): void;
}

export function createMigrationStatus(now: () => number = Date.now): MigrationStatus {
  let started: number | null = null;
  let finished: number | null = null;
  let failed: string | null = null;
  let consent: MigrationConsentRequest | null = null;
  let rejected = false;
  return {
    handle(raw) {
      if (typeof raw !== "object" || raw === null) return;
      const m = raw as { type?: unknown; state?: unknown; userMessage?: unknown; fromVersion?: unknown; toVersion?: unknown };
      if (m.type !== MIGRATION_STATUS_MESSAGE) return;
      if (m.state === "consent-required") {
        if (Number.isInteger(m.fromVersion) && Number.isInteger(m.toVersion)) {
          consent = { fromVersion: m.fromVersion as number, toVersion: m.toVersion as number };
        }
      } else if (m.state === "started") {
        started = now();
        finished = null;
        failed = null;
      } else if (m.state === "done") {
        started = null;
        finished = now();
      } else if (m.state === "open-failed") {
        rejected = true;
      } else if (m.state === "failed" && typeof m.userMessage === "string") {
        started = null;
        failed = m.userMessage;
      }
    },
    consentRequest: () => consent,
    inProgress: () => started !== null,
    startedAt: () => started,
    finishedAt: () => finished,
    failure: () => failed,
    keyRejected: () => rejected,
    markBackendExited() {
      if (started === null) return;
      started = null;
      failed = MIGRATION_INTERRUPTED_MESSAGE;
    },
    reset() {
      started = null;
      finished = null;
      failed = null;
      consent = null;
      rejected = false;
    },
  };
}

/** Accord transmis au serveur (`PRAXIA_MIGRATION_CONSENT`) : exactement ce passage de version. */
export function migrationConsentValue(req: MigrationConsentRequest): string {
  return `${String(req.fromVersion)}:${String(req.toVersion)}`;
}

/** Boîte de l'accord : Quitter par défaut (et sur Échap) ; la mise à jour demande un clic explicite. */
export function migrationConsentDialog(req: MigrationConsentRequest): {
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  confirmId: number;
} {
  return {
    message: "Build d'essai : mettre à jour la VRAIE base ?",
    detail:
      `Ce build d'essai (non publié) doit faire passer votre vraie base du format v${String(req.fromVersion)} ` +
      `au format v${String(req.toVersion)}. Une copie de sauvegarde sera faite avant, mais la version publiée de ` +
      "Praxia pourrait ne plus rouvrir la base ensuite. Rien n'a été modifié pour l'instant.",
    buttons: ["Quitter Praxia", "Mettre à jour la vraie base"],
    defaultId: 0,
    cancelId: 0,
    confirmId: 1,
  };
}

/**
 * Échéance de l'attente de /health : prolongée (jamais raccourcie) tant qu'une migration est en cours, puis
 * jusqu'à `MIGRATION_DONE_GRACE_MS` après sa fin (le serveur doit encore ouvrir son port).
 */
export function healthDeadlineMs(o: {
  start: number;
  timeoutMs: number;
  migrationStartedAt: number | null;
  migrationFinishedAt?: number | null;
}): number {
  const normal = o.start + o.timeoutMs;
  if (o.migrationStartedAt !== null) return Math.max(normal, o.migrationStartedAt + MIGRATION_WAIT_CAP_MS);
  if (o.migrationFinishedAt !== undefined && o.migrationFinishedAt !== null) {
    return Math.max(normal, o.migrationFinishedAt + MIGRATION_DONE_GRACE_MS);
  }
  return normal;
}

/** Écran affiché pendant la migration : ouvert au début, fermé à la fin ou à l'échec, sinon inchangé. */
export function migrationNoticeTransition(wasInProgress: boolean, nowInProgress: boolean): "show" | "close" | null {
  if (!wasInProgress && nowInProgress) return "show";
  if (wasInProgress && !nowInProgress) return "close";
  return null;
}

interface MigrationSource {
  on(event: "message", listener: (raw: unknown) => void): unknown;
  on(event: "exit", listener: () => void): unknown;
}

/**
 * Branche l'état de migration sur le processus serveur : messages du serveur, fenêtre « ne quittez pas » ouverte
 * au début et fermée à la fin ; si le serveur s'arrête en pleine migration, fenêtre fermée et échec signalé.
 * À appeler juste après le lancement, avant les autres écouteurs « exit » (ils lisent l'échec).
 */
export function wireMigrationStatus(
  child: MigrationSource,
  status: MigrationStatus,
  notice: { show: () => void; close: () => void },
): void {
  const apply = (update: () => void): void => {
    const was = status.inProgress();
    update();
    const step = migrationNoticeTransition(was, status.inProgress());
    if (step === "show") notice.show();
    else if (step === "close") notice.close();
  };
  child.on("message", (raw: unknown) => apply(() => status.handle(raw)));
  child.on("exit", () => apply(() => status.markBackendExited()));
}

/**
 * Petite fenêtre affichée au-dessus de l'app pendant la sauvegarde et la mise à jour de la base (grosse base :
 * plusieurs minutes). Page statique sans script ; mêmes couleurs que la page d'attente du démarrage.
 */
export const MIGRATION_NOTICE_HTML = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'" />
<title>Praxia</title>
<style>
  html, body { margin: 0; height: 100%; }
  body {
    background: #f7f5ef;
    color: #2a2a28;
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 6px;
    padding: 0 24px;
    box-sizing: border-box;
  }
  .title { font-size: 15px; font-weight: 600; }
  .label { font-size: 13px; opacity: 0.75; }
</style>
</head>
<body>
  <div class="title">Sauvegarde de vos données avant mise à jour</div>
  <div class="label">Cela peut prendre quelques minutes : ne quittez pas Praxia et n'éteignez pas l'ordinateur.</div>
</body>
</html>`;

/**
 * Jeton du protocole d'accord, utilisé par le serveur DANS sa branche de refus sans accord
 * (`packages/server/src/persistence/db.ts`) : présent dans le bundle esbuild si et seulement si ce refus y est.
 */
export const MIGRATION_CONSENT_BUNDLE_MARKER = "PRAXIA_MIGRATION_CONSENT_PROTOCOL_v1";

/** Bundle serveur périmé en build d'essai sur la vraie base : réessayer ne changerait rien (erreur fatale). */
export class StaleBackendBundleError extends Error {
  override name = "StaleBackendBundleError";
}

/**
 * Build d'essai sur la VRAIE base : refuse un serveur qui ne sait pas demander l'accord avant de migrer.
 * Contrôle fait sur le fichier, AVANT le lancement (un message du serveur arriverait après le début de la migration).
 */
export function assertBackendAsksMigrationConsent(bundleSource: string): void {
  if (bundleSource.includes(MIGRATION_CONSENT_BUNDLE_MARKER)) return;
  throw new StaleBackendBundleError(
    "Build d'essai sur la vraie base : le serveur (dist-electron/backend-bundle.cjs) est trop ancien pour demander " +
      "votre accord avant une mise à jour de la base. Il n'a pas été lancé ; rien n'a été modifié. " +
      "Reconstruisez-le (pnpm --filter @praxia/desktop bundle:backend), ou construisez le build d'essai par " +
      "scripts/release/build-mac-local.sh.",
  );
}

/** « Quitter Praxia » choisi sur la demande d'accord : fermeture voulue, ni « Réessayer » ni boîte d'erreur. */
export class MigrationConsentDeclinedError extends Error {
  override name = "MigrationConsentDeclinedError";
}

// Le serveur signale au processus principal une migration de base en cours (sauvegarde d'une grosse base : plus
// longue que la première attente de /health). Le principal ne doit pas l'arrêter pendant ce temps, et doit afficher
// à l'avocat le message d'échec que le serveur fournit.
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MIGRATION_STATUS_MESSAGE,
  MIGRATION_DONE_GRACE_MS,
  MIGRATION_INTERRUPTED_MESSAGE,
  MIGRATION_WAIT_CAP_MS,
  createMigrationStatus,
  healthDeadlineMs, MIGRATION_NOTICE_HTML, migrationNoticeTransition, wireMigrationStatus } from "../electron/migration-status";

describe("état de migration remonté par le serveur", () => {
  it("même type de message que le serveur", () => {
    const server = readFileSync(
      path.resolve(__dirname, "../../server/src/persistence/migration-backup.ts"),
      "utf8",
    );
    expect(server).toContain(`MIGRATION_STATUS_MESSAGE = "${MIGRATION_STATUS_MESSAGE}"`);
  });

  it("started → en cours ; done → plus en cours ; failed → message pour l'avocat", () => {
    const s = createMigrationStatus();
    expect(s.inProgress()).toBe(false);
    s.handle({ type: MIGRATION_STATUS_MESSAGE, state: "started", fromVersion: 14 });
    expect(s.inProgress()).toBe(true);
    s.handle({ type: MIGRATION_STATUS_MESSAGE, state: "done" });
    expect(s.inProgress()).toBe(false);
    expect(s.failure()).toBeNull();
    s.handle({ type: MIGRATION_STATUS_MESSAGE, state: "started", fromVersion: 14 });
    s.handle({ type: MIGRATION_STATUS_MESSAGE, state: "failed", code: "backup_failed", userMessage: "Vos données n'ont pas été modifiées." });
    expect(s.inProgress()).toBe(false);
    expect(s.failure()).toBe("Vos données n'ont pas été modifiées.");
  });

  it("open-failed (clé refusée par la base) : keyRejected, et reset l'efface", () => {
    const s = createMigrationStatus();
    expect(s.keyRejected()).toBe(false);
    s.handle({ type: MIGRATION_STATUS_MESSAGE, state: "open-failed", code: "wrong_key" });
    expect(s.keyRejected()).toBe(true);
    expect(s.inProgress()).toBe(false);
    s.reset();
    expect(s.keyRejected()).toBe(false);
  });

  it("ignore tout autre message ou une forme invalide", () => {
    const s = createMigrationStatus();
    for (const raw of [null, "x", { type: "praxia:secrets" }, { type: MIGRATION_STATUS_MESSAGE, state: "bogus" },
      { type: MIGRATION_STATUS_MESSAGE, state: "failed", userMessage: 42 }]) {
      s.handle(raw);
    }
    expect(s.inProgress()).toBe(false);
    expect(s.failure()).toBeNull();
  });

  it("done garde l'heure de fin ; un nouveau started l'efface", () => {
    let t = 1_000;
    const s = createMigrationStatus(() => t);
    s.handle({ type: MIGRATION_STATUS_MESSAGE, state: "started", fromVersion: 14 });
    expect(s.finishedAt()).toBeNull();
    t = 900_000;
    s.handle({ type: MIGRATION_STATUS_MESSAGE, state: "done" });
    expect(s.finishedAt()).toBe(900_000);
    s.handle({ type: MIGRATION_STATUS_MESSAGE, state: "started", fromVersion: 14 });
    expect(s.finishedAt()).toBeNull();
  });

  it("serveur arrêté pendant la migration : échec signalé (fin de l'attente) ; hors migration : rien", () => {
    const s = createMigrationStatus();
    s.markBackendExited();
    expect(s.failure()).toBeNull();
    s.handle({ type: MIGRATION_STATUS_MESSAGE, state: "started", fromVersion: 14 });
    s.markBackendExited();
    expect(s.inProgress()).toBe(false);
    expect(s.failure()).toBe(MIGRATION_INTERRUPTED_MESSAGE);
    expect(MIGRATION_INTERRUPTED_MESSAGE).toMatch(/copie de sauvegarde/);
  });

  it("reset() efface l'état (nouveau lancement du serveur)", () => {
    const s = createMigrationStatus();
    s.handle({ type: MIGRATION_STATUS_MESSAGE, state: "failed", code: "migration_failed", userMessage: "m" });
    s.reset();
    expect(s.failure()).toBeNull();
  });
});

describe("échéance de l'attente de /health", () => {
  it("sans migration : l'attente normale", () => {
    expect(healthDeadlineMs({ start: 0, timeoutMs: 15_000, migrationStartedAt: null })).toBe(15_000);
  });
  it("migration en cours : prolongée jusqu'au plafond compté depuis son début, jamais raccourcie", () => {
    expect(healthDeadlineMs({ start: 0, timeoutMs: 15_000, migrationStartedAt: 5_000 })).toBe(5_000 + MIGRATION_WAIT_CAP_MS);
    expect(MIGRATION_WAIT_CAP_MS).toBeGreaterThan(15_000);
  });
  it("migration finie : au moins 15 s après la fin pour que le serveur écoute (pas de boîte /health après succès)", () => {
    expect(healthDeadlineMs({ start: 0, timeoutMs: 15_000, migrationStartedAt: null, migrationFinishedAt: 600_000 })).toBe(
      600_000 + MIGRATION_DONE_GRACE_MS,
    );
    expect(MIGRATION_DONE_GRACE_MS).toBe(15_000);
    // Fin très tôt : l'attente normale l'emporte.
    expect(healthDeadlineMs({ start: 0, timeoutMs: 60_000, migrationStartedAt: null, migrationFinishedAt: 1_000 })).toBe(60_000);
  });
});

describe("écran « sauvegarde avant mise à jour — ne quittez pas »", () => {
  it("s'ouvre au début de la migration, se ferme à la fin ou à l'échec, ne bouge pas sinon", () => {
    expect(migrationNoticeTransition(false, true)).toBe("show");
    expect(migrationNoticeTransition(true, false)).toBe("close");
    expect(migrationNoticeTransition(true, true)).toBeNull();
    expect(migrationNoticeTransition(false, false)).toBeNull();
  });

  it("câblage sur le processus serveur : fenêtre ouverte au début, fermée à la fin, fermée et échec si le serveur meurt", () => {
    const child = new EventEmitter();
    const status = createMigrationStatus();
    const calls: string[] = [];
    wireMigrationStatus(child, status, { show: () => calls.push("show"), close: () => calls.push("close") });
    child.emit("message", { type: MIGRATION_STATUS_MESSAGE, state: "started", fromVersion: 14 });
    child.emit("message", { type: MIGRATION_STATUS_MESSAGE, state: "started", fromVersion: 14 });
    child.emit("message", { type: MIGRATION_STATUS_MESSAGE, state: "done" });
    expect(calls).toEqual(["show", "close"]);
    child.emit("message", { type: MIGRATION_STATUS_MESSAGE, state: "started", fromVersion: 14 });
    child.emit("exit", null, "SIGKILL");
    expect(calls).toEqual(["show", "close", "show", "close"]);
    expect(status.failure()).toBe(MIGRATION_INTERRUPTED_MESSAGE);
  });

  it("main.ts branche le câblage sur le serveur lancé et coupe la relance auto après un échec de migration", () => {
    const main = readFileSync(path.resolve(__dirname, "../electron/main.ts"), "utf8");
    expect(main).toMatch(/wireMigrationStatus\(child, backendMigration,/);
    expect(main).toMatch(/migrationFailed: backendMigration\.failure\(\) !== null/);
    expect(main).toMatch(/migrationFinishedAt: backendMigration\.finishedAt\(\)/);
  });

  it("main.ts : dossier capturé avant la clé ; après l'ouverture prouvée, afterDatabaseOpened avec CE dossier et le sel utilisé", () => {
    // Le comportement (ordre, échec de markRestoreVerified, sel de restauration, dossier changé) est testé sur
    // afterDatabaseOpened (tests/auth/db-key.test.ts) ; main.ts ne se charge pas hors Electron : on vérifie le câblage.
    const main = readFileSync(path.resolve(__dirname, "../electron/main.ts"), "utf8");
    const start = main.indexOf("async function startLocalServices(");
    const body = main.slice(start, main.indexOf("\n}\n", start));
    const capture = body.indexOf("const dataRootAtStart = praxiaStorage.dataRoot;");
    const obtain = body.indexOf("await obtainDbKey(dataRootAtStart);");
    const healthy = body.indexOf("approvedMigrationConsent = null;");
    const after = body.indexOf("await afterDatabaseOpened({");
    expect(capture).toBeGreaterThan(0);
    expect(obtain).toBeGreaterThan(capture);
    expect(after).toBeGreaterThan(healthy);
    const call = body.slice(after, body.indexOf("});", after));
    expect(call).toContain("dataRoot: dataRootAtStart");
    expect(call).toContain("usedSalt: praxiaDbSaltFor(dataRootAtStart)");
    expect(call).toContain("stillSameDataRoot: () => praxiaStorage?.dataRoot === dataRootAtStart");
    // Plus de copie ni de marquage en direct (l'échec de markRestoreVerified ne doit plus être avalé).
    expect(body).not.toContain("mirrorProvenSalt(");
    expect(body).not.toContain("markRestoreVerified(");
  });

  it("main.ts : l'attente du serveur s'arrête dès que la base refuse la clé (pas 15 s pour rien)", () => {
    const main = readFileSync(path.resolve(__dirname, "../electron/main.ts"), "utf8");
    const body = main.slice(main.indexOf("async function waitForBackend("), main.indexOf("const probe = await probeOwnBackend"));
    expect(body).toContain("if (backendMigration.keyRejected()) return false;");
  });

  it("page statique, sans script, avec le message pour l'avocat", () => {
    expect(MIGRATION_NOTICE_HTML).toContain("Sauvegarde de vos données avant mise à jour");
    expect(MIGRATION_NOTICE_HTML).toContain("ne quittez pas Praxia");
    expect(MIGRATION_NOTICE_HTML.toLowerCase()).not.toContain("<script");
  });
});

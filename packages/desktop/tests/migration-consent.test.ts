// Build d'essai lancé sur la VRAIE base (PRAXIA_DEV_USE_REAL_DATA=1, mode « real-trial ») : aucune migration de
// schéma sans accord explicite. Le serveur refuse et le demande (message IPC « consent-required ») ; l'app montre
// une boîte (Quitter par défaut) et ne relance le serveur avec l'accord que sur un clic explicite.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MIGRATION_STATUS_MESSAGE,
  createMigrationStatus,
  migrationConsentDialog,
  migrationConsentValue,
} from "../electron/migration-status";
import { decideBackendExit } from "../electron/backend-supervisor";

const main = readFileSync(path.resolve(__dirname, "../electron/main.ts"), "utf8");
const spawnEnv = readFileSync(path.resolve(__dirname, "../electron/backend-spawn-env.ts"), "utf8");
const serverDb = readFileSync(path.resolve(__dirname, "../../server/src/persistence/db.ts"), "utf8");

describe("demande d'accord avant migration (build d'essai sur la vraie base)", () => {
  it("le message « consent-required » du serveur est retenu, puis effacé au relancement", () => {
    const s = createMigrationStatus();
    expect(s.consentRequest()).toBeNull();
    s.handle({ type: MIGRATION_STATUS_MESSAGE, state: "consent-required", fromVersion: 14, toVersion: 20 });
    expect(s.consentRequest()).toEqual({ fromVersion: 14, toVersion: 20 });
    expect(s.inProgress()).toBe(false);
    expect(s.failure()).toBeNull();
    s.reset();
    expect(s.consentRequest()).toBeNull();
  });

  it("forme invalide ignorée", () => {
    const s = createMigrationStatus();
    for (const raw of [
      { type: MIGRATION_STATUS_MESSAGE, state: "consent-required" },
      { type: MIGRATION_STATUS_MESSAGE, state: "consent-required", fromVersion: "14", toVersion: 20 },
      { type: MIGRATION_STATUS_MESSAGE, state: "consent-required", fromVersion: 14.5, toVersion: 20 },
    ]) s.handle(raw);
    expect(s.consentRequest()).toBeNull();
  });

  it("l'accord a le format que le serveur attend (<de>:<vers>)", () => {
    expect(migrationConsentValue({ fromVersion: 14, toVersion: 20 })).toBe("14:20");
    expect(serverDb).toContain("`${String(fromVersion)}:${String(SCHEMA_VERSION)}`");
    expect(serverDb).toContain("process.env.PRAXIA_MIGRATION_CONSENT");
  });

  it("boîte : vraie base et versions nommées, Quitter par défaut et sur Échap", () => {
    const d = migrationConsentDialog({ fromVersion: 14, toVersion: 20 });
    expect(d.message).toMatch(/VRAIE base/);
    expect(d.detail).toMatch(/v14/);
    expect(d.detail).toMatch(/v20/);
    expect(d.buttons[d.defaultId]).toMatch(/Quitter/);
    expect(d.cancelId).toBe(d.defaultId);
    expect(d.buttons[d.confirmId]).toMatch(/Mettre à jour la vraie base/);
    expect(d.confirmId).not.toBe(d.defaultId);
  });

  it("serveur arrêté après la demande : pas de relance automatique", () => {
    expect(decideBackendExit({ unexpected: true, restartsSoFar: 0, migrationFailed: true })).toEqual({ kind: "ignore" });
    expect(main).toMatch(/migrationFailed: backendMigration\.failure\(\) !== null \|\| backendMigration\.consentRequest\(\) !== null/);
  });

  it("main : exigence posée en real-trial seulement, toujours écrasée (jamais héritée de l'environnement)", () => {
    // main.ts calcule la valeur ; buildBackendSpawnEnv la pose TOUJOURS (une valeur héritée est écrasée, cf.
    // backend-spawn-env.test.ts : PRAXIA_MIGRATION_CONSENT hérité "granted" → "").
    expect(main).toMatch(
      /migrationConsent: devTrialMode === "real-trial" \? \(approvedMigrationConsent \?\? "required"\) : ""/,
    );
    expect(spawnEnv).toMatch(/PRAXIA_MIGRATION_CONSENT: v\.migrationConsent,/);
  });

  it("main : l'attente s'arrête sur la demande, la boîte est montrée, relance avec l'accord seulement sur clic", () => {
    expect(main).toMatch(/if \(backendMigration\.consentRequest\(\) !== null\) return false;/);
    expect(main).toMatch(
      /const consent = backendMigration\.consentRequest\(\);\s*if \(consent !== null && devTrialMode === "real-trial"\)[\s\S]{0,400}migrationConsentDialog\(consent\)[\s\S]{0,900}response === dialogSpec\.confirmId[\s\S]{0,200}approvedMigrationConsent = migrationConsentValue\(consent\);[\s\S]{0,200}return startLocalServices\(healthTimeoutMs\);/,
    );
  });

  it("main : fenêtre « Sauvegarde… » marquée en build d'essai (pastille + titre)", () => {
    expect(main).toMatch(
      /function showMigrationNotice\(\)[\s\S]{0,1600}if \(devTrialMode !== null\)[\s\S]{0,300}insertCSS\(devTrialBannerCss\(mode\), \{ cssOrigin: "user" \}\)/,
    );
    expect(main).toMatch(/function showMigrationNotice\(\)[\s\S]{0,1200}title: devProfileWindowTitle\(devTrialMode !== null, "Praxia", devTrialMode \?\? "profile"\)/);
  });
});

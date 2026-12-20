// I-A (relecture #608) : en `electron .` avec PRAXIA_DEV_USE_REAL_DATA=1, dist-electron/backend-bundle.cjs n'est pas
// reconstruit. Un bundle d'avant #608 ignore PRAXIA_MIGRATION_CONSENT et migrerait la vraie base sans accord. Le
// contrôle se fait AVANT de lancer le serveur (un message IPC arriverait après le début de la migration).
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isRetriableBootError } from "../electron/boot-retry";
import { devProfileRefusal } from "../electron/dev-data-profile";
import {
  MIGRATION_CONSENT_BUNDLE_MARKER,
  MigrationConsentDeclinedError,
  StaleBackendBundleError,
  assertBackendAsksMigrationConsent,
} from "../electron/migration-status";

const main = readFileSync(path.resolve(__dirname, "../electron/main.ts"), "utf8");
const serverDb = readFileSync(path.resolve(__dirname, "../../server/src/persistence/db.ts"), "utf8");

describe("build d'essai sur la vraie base : serveur qui sait demander l'accord, sinon refus", () => {
  it("le marqueur est le jeton du protocole, déclaré par le serveur et utilisé DANS sa branche de refus", () => {
    expect(MIGRATION_CONSENT_BUNDLE_MARKER).toBe("PRAXIA_MIGRATION_CONSENT_PROTOCOL_v1");
    expect(serverDb).toContain(`const MIGRATION_CONSENT_PROTOCOL = "${MIGRATION_CONSENT_BUNDLE_MARKER}";`);
    const refusal = serverDb.slice(serverDb.indexOf('code: "consent_required"'), serverDb.indexOf("throw failure;", serverDb.indexOf('code: "consent_required"')));
    expect(refusal).toContain("${MIGRATION_CONSENT_PROTOCOL}");
  });

  it("bundle d'avant #608 (sans lecture de l'accord) : refusé, message clair, non réessayable", () => {
    // Bundle qui lit la variable mais n'a pas le refus (ou d'avant #608) : refusé.
    const stale = 'var x = process.env.PRAXIA_DB_KEY; var c = process.env.PRAXIA_MIGRATION_CONSENT; migrate();';
    let thrown: unknown;
    try {
      assertBackendAsksMigrationConsent(stale);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(StaleBackendBundleError);
    expect(isRetriableBootError(thrown)).toBe(false);
    const message = (thrown as Error).message;
    expect(message).toMatch(/vraie base/);
    expect(message).toMatch(/rien n'a été modifié/i);
    expect(message).toMatch(/bundle:backend|build-mac-local/);
  });

  it("bundle à jour : accepté", () => {
    expect(() =>
      assertBackendAsksMigrationConsent('var MIGRATION_CONSENT_PROTOCOL = "PRAXIA_MIGRATION_CONSENT_PROTOCOL_v1";'),
    ).not.toThrow();
  });

  it("main.ts : contrôle en real-trial seulement, avant le spawn du serveur", () => {
    const start = main.indexOf("async function startBackend(");
    const spawnAt = main.indexOf("spawn(process.execPath, [entry]", start);
    const check = main.indexOf("assertBackendAsksMigrationConsent(readFileSync(entry", start);
    expect(start).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(start);
    expect(check).toBeLessThan(spawnAt);
    expect(main.slice(start, check)).toMatch(/if \(devTrialMode === "real-trial"\)\s*\{?\s*$/);
  });

  it("m1 : « Quitter Praxia » sur la demande d'accord → erreur non réessayable, sans seconde boîte pendant la fermeture", () => {
    expect(isRetriableBootError(new MigrationConsentDeclinedError("x"))).toBe(false);
    const quit = main.indexOf("app.quit();\n      throw new MigrationConsentDeclinedError(");
    expect(quit).toBeGreaterThan(-1);
    expect(main).not.toMatch(/throw new BootServiceError\("Mise à jour de la vraie base refusée/);
    expect(main).toMatch(/boot\.reason === "fatal" && !\(err instanceof MigrationConsentDeclinedError\)/);
  });

  it("m2 : l'accord ne sert qu'une fois — effacé au premier /health réussi (base restaurée du coffre = nouvel accord)", () => {
    const fn = main.indexOf("const ready = await waitForBackend(healthTimeoutMs);");
    const clear = main.indexOf("approvedMigrationConsent = null;", fn);
    const lock = main.indexOf("armIdleLock();", fn);
    expect(fn).toBeGreaterThan(-1);
    expect(clear).toBeGreaterThan(main.indexOf("if (!ready) {", fn));
    expect(clear).toBeLessThan(lock);
  });

  it("restauration depuis le coffre refusée en mode d'essai (elle remplacerait la vraie base), comme le reste du coffre", () => {
    expect(devProfileRefusal(true, "vault-restore", "real-trial")).toMatch(/Build d'essai sur la vraie base.*restauration depuis le coffre/);
    expect(devProfileRefusal(true, "vault-restore", "profile")).toMatch(/restauration depuis le coffre/);
    expect(devProfileRefusal(false, "vault-restore", "real-trial")).toBeNull();
    const handler = main.indexOf('secureIpc.handle("praxia:vault-restore"');
    expect(handler).toBeGreaterThan(-1);
    expect(main.slice(handler, handler + 200)).toMatch(/=>\s*\{\s*refuseInDevProfile\("vault-restore"\);/);
  });
});

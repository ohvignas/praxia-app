// Ordre de démarrage du mode sonde dans `electron/main.ts`. Le processus principal ne s'exécute pas hors Electron :
// ces contrôles portent sur son texte. Ils prouvent que (1) le drapeau est lu et les chemins déplacés AVANT tout
// `app.getPath`, le verrou d'instance et Crashpad ; (2) la garde safeStorage est verrouillée avant tout (`use-mock-keychain` posé, mais non prouvé ici) ;
// (3) en mode sonde, `whenReady` charge l'écran puis s'arrête AVANT de lire `storage.json` et de démarrer quoi que ce
// soit ; (4) `obtainDbKey` et `startLocalServices` refusent d'emblée en mode sonde (défense si un appel IPC y mène).
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const main = readFileSync(path.join(__dirname, "..", "electron", "main.ts"), "utf8");
const at = (needle: string) => {
  const i = main.indexOf(needle);
  expect(i, `introuvable dans main.ts : ${needle}`).toBeGreaterThanOrEqual(0);
  return i;
};

describe("main.ts — mode sonde", () => {
  it("drapeau lu, Trousseau factice et chemins déplacés avant tout getPath, le verrou et Crashpad", () => {
    const resolveAt = at("const probeInput = {");
    const firstGetPath = main.indexOf('app.getPath("');
    expect(resolveAt).toBeLessThan(firstGetPath);
    expect(resolveAt).toBeLessThan(at("app.requestSingleInstanceLock()"));
    expect(resolveAt).toBeLessThan(at("crashReporter.start("));
    const block = main.slice(resolveAt, firstGetPath);
    expect(block).toContain('app.commandLine.appendSwitch("use-mock-keychain")');
    for (const name of ["userData", "sessionData", "crashDumps"]) expect(block).toContain(`app.setPath("${name}"`);
    expect(block).toMatch(/process\.exit\(1\)/);
  });

  it("racine temporaire et home fixés par le système, jamais par TMPDIR ni HOME (relecture B1)", () => {
    const resolveAt = at("const probeInput = {");
    const call = main.slice(resolveAt, main.indexOf("\n  };", resolveAt));
    expect(call).toContain("systemTmpRoots: systemTempRoots");
    expect(call).toContain("os.userInfo().homedir");
    expect(call).toContain("readStorageJson: readStorageJsonFile");
    expect(call).not.toContain("os.tmpdir()");
    expect(call).not.toContain("os.homedir()");
  });

  it("garde safeStorage verrouillée avant tout (pas de preuve tautologique par hasSwitch), dossier revérifié avant setPath", () => {
    const lock = at("lockSafeStorageForProbe();");
    const append = at('app.commandLine.appendSwitch("use-mock-keychain")');
    const firstSetPath = at('app.setPath("userData"');
    expect(lock).toBeLessThan(append);
    expect(lock).toBeLessThan(firstSetPath);
    expect(lock).toBeLessThan(at("void app.whenReady().then("));
    // Relire le drapeau qu'on vient de poser ne prouve rien : plus de `hasSwitch` comme garde d'arrêt.
    expect(main).not.toMatch(/if \(!app\.commandLine\.hasSwitch\("use-mock-keychain"\)\)/);
    const recheck = main.indexOf("resolveProbeMode(", append);
    expect(recheck).toBeGreaterThan(append);
    expect(recheck).toBeLessThan(firstSetPath);
  });

  it("trace probe-ready : jeton de l'exécution et état réel du Trousseau factice", () => {
    const ready = at("path.join(dir, PROBE_READY_FILE)");
    const around = main.slice(ready - 200, ready + 300);
    expect(around).toContain("probeReadyText(");
    expect(around).toContain('app.commandLine.hasSwitch("use-mock-keychain")');
  });

  it("aucun réseau sortant en mode sonde : notes de version, compte, licence, serveur juridique coupés d'emblée", () => {
    for (const channel of [
      "praxia:get-release-notes",
      "praxia:login-activate-license",
      "praxia:activate-license",
      "praxia:legal-api-health",
      "praxia:legal-release-notes",
    ]) {
      const start = at(`secureIpc.handle("${channel}"`);
      const head = main.slice(start, main.indexOf("\n", main.indexOf("\n", start) + 1));
      expect(head, channel).toMatch(/probeDir !== null|refuseInProbe\(/);
    }
  });

  it("le mode d'essai par variable n'est pas évalué en mode sonde", () => {
    const devProfileAt = at("resolveDevDataProfile({");
    const guard = main.lastIndexOf("probeDir === null", devProfileAt);
    expect(guard).toBeGreaterThan(at("const probeInput = {"));
  });

  it("whenReady : en mode sonde, l'écran est chargé puis retour, avant storage.json, Link et services", () => {
    const ready = at("void app.whenReady().then(");
    const branch = main.indexOf("if (probeDir !== null) {", ready);
    expect(branch).toBeGreaterThan(ready);
    const after = main.slice(ready);
    const storageAt = ready + after.indexOf("praxiaStorage = loadExistingStorageConfig();");
    expect(branch).toBeLessThan(storageAt);
    const body = main.slice(branch, main.indexOf("\n  }\n", branch));
    expect(body).toContain("loadRendererApp()");
    expect(body).toContain("return;");
    for (const forbidden of ["startLocalServices", "obtainDbKey", "loadLinkConfig", "initAppUpdater", "scheduleLicenseRevalidate"]) {
      expect(body).not.toContain(forbidden);
    }
  });

  it("obtainDbKey et startLocalServices refusent d'emblée en mode sonde", () => {
    expect(main).toMatch(/async function obtainDbKey\(dataRoot: string \| null\): Promise<void> \{\n\s+refuseInProbe\("/);
    expect(main).toMatch(/async function startLocalServices\([^)]*\): Promise<\{ ready: true \}> \{\n\s+refuseInProbe\("/);
  });

  it("trace probe-ready écrite seulement une fois le vrai écran chargé (pas la page d'attente data:)", () => {
    const ready = at("path.join(dir, PROBE_READY_FILE)");
    const around = main.slice(ready - 600, ready + 400);
    expect(around).toMatch(/startsWith\("data:"\)/);
  });
});

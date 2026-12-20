// I1 (relecture de sécurité de #653) : garde du processus principal sur le démarrage des services locaux (et donc
// l'accès aux dossiers). Tant que la charte n'est pas finalisée, seul l'accueil peut les démarrer : il en a besoin à
// l'étape bibliothèque, avant la charte. Le démarrage automatique et le déverrouillage sont refusés.
// Partie 1 : la garde elle-même, exécutée. Partie 2 : son câblage dans main.ts, lu dans son texte (le processus
// principal ne s'exécute pas hors Electron).
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { CHARTER_REQUIRED, CharterRequiredError, createCharterStartGate, unlessCharterRequired } from "../electron/charter-start-gate";

const gateWith = (finalized: boolean | "erreur") => {
  const isFinalized = vi.fn(async () => {
    if (finalized === "erreur") throw new Error("lecture impossible");
    return finalized;
  });
  return { gate: createCharterStartGate({ isFinalized }), isFinalized };
};

describe("garde de démarrage des services", () => {
  it("démarrage automatique sans charte finalisée : refusé avec le code charter_required", async () => {
    const { gate } = gateWith(false);
    expect(await gate.startAllowed()).toBe(false);
    const err = await gate.assertStartAllowed().then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(CharterRequiredError);
    expect((err as CharterRequiredError).code).toBe(CHARTER_REQUIRED);
    expect(CHARTER_REQUIRED).toBe("charter_required");
  });

  it("charte finalisée : démarrage permis, sans que l'accueil l'ait demandé", async () => {
    const { gate } = gateWith(true);
    expect(await gate.startAllowed()).toBe(true);
    await expect(gate.assertStartAllowed()).resolves.toBeUndefined();
  });

  it("accueil : il demande les services avant la charte, le démarrage est permis", async () => {
    const { gate } = gateWith(false);
    gate.allowForOnboarding();
    expect(await gate.startAllowed()).toBe(true);
    await expect(gate.assertStartAllowed()).resolves.toBeUndefined();
  });

  it("déverrouillage pendant l'accueil (même session) : permis", async () => {
    const { gate } = gateWith(false);
    gate.allowForOnboarding();
    await gate.assertStartAllowed(); // premier démarrage, à l'étape bibliothèque
    await expect(gate.assertStartAllowed()).resolves.toBeUndefined(); // redémarrage après verrouillage
  });

  it("déverrouillage hors accueil sans charte : refus propre (code, pas d'exception chez l'appelant)", async () => {
    const { gate } = gateWith(false);
    const run = vi.fn(async () => {
      await gate.assertStartAllowed();
      return { ready: true as const };
    });
    expect(await unlessCharterRequired(run)).toEqual({ ready: false, reason: "charter_required" });
  });

  it("unlessCharterRequired laisse passer un succès et toute autre erreur", async () => {
    expect(await unlessCharterRequired(async () => ({ ready: true as const }))).toEqual({ ready: true });
    await expect(unlessCharterRequired(async () => Promise.reject(new Error("Touch ID")))).rejects.toThrow("Touch ID");
  });

  it("le drapeau « l'accueil a demandé les services » est remis à zéro quand l'accueil se termine", async () => {
    let finalized = false;
    const gate = createCharterStartGate({ isFinalized: async () => finalized });
    gate.allowForOnboarding();
    expect(await gate.startAllowed()).toBe(true);
    gate.onboardingFinished();
    // Remis à zéro : sans charte finalisée, plus rien ne démarre.
    expect(await gate.startAllowed()).toBe(false);
    finalized = true;
    expect(await gate.startAllowed()).toBe(true);
  });

  it("le drapeau ne vit que dans cette garde : une autre garde (autre session) ne l'a pas", async () => {
    const a = gateWith(false).gate;
    a.allowForOnboarding();
    const b = gateWith(false).gate;
    expect(await b.startAllowed()).toBe(false);
  });

  it("charte illisible : refus (fail-closed), jamais une exception brute", async () => {
    const { gate } = gateWith("erreur");
    expect(await gate.startAllowed()).toBe(false);
    await expect(gate.assertStartAllowed()).rejects.toBeInstanceOf(CharterRequiredError);
  });

  it("la charte est relue à chaque démarrage (aucun cache)", async () => {
    const { gate, isFinalized } = gateWith(true);
    await gate.startAllowed();
    await gate.startAllowed();
    expect(isFinalized).toHaveBeenCalledTimes(2);
  });

  it("la garde n'expose que ses quatre opérations (le drapeau n'est pas lisible ni posable autrement)", () => {
    expect(Object.keys(gateWith(false).gate).sort()).toEqual(["allowForOnboarding", "assertStartAllowed", "onboardingFinished", "startAllowed"]);
  });
});

const main = readFileSync(path.join(__dirname, "..", "electron", "main.ts"), "utf8");
const at = (needle: string, from = 0) => {
  const i = main.indexOf(needle, from);
  expect(i, `introuvable dans main.ts : ${needle}`).toBeGreaterThanOrEqual(0);
  return i;
};
const count = (needle: string) => main.split(needle).length - 1;

describe("main.ts — câblage de la garde", () => {
  it("la garde lit charter-acceptance.json par le principal, à chaque appel", () => {
    const start = at("const charterStartGate = createCharterStartGate({");
    const block = main.slice(start, main.indexOf("\n});", start));
    expect(block).toContain("isCharterFinalized(await createCharterFileStore(app.getPath(\"userData\")).readFile())");
  });

  it("startLocalServices : garde après le refus du mode sonde et le « déjà démarré », AVANT Touch ID et tout service", () => {
    const fn = at("async function startLocalServices(");
    const body = main.slice(fn, at("\n}\n", fn));
    const guard = body.indexOf("await charterStartGate.assertStartAllowed();");
    expect(guard).toBeGreaterThan(body.indexOf('refuseInProbe("le démarrage des services locaux");'));
    expect(guard).toBeGreaterThan(body.indexOf("if (backendProcess !== null) return { ready: true };"));
    expect(guard).toBeLessThan(body.indexOf("await obtainDbKey(dataRootAtStart);"));
    expect(guard).toBeLessThan(body.indexOf("await startOllama();"));
    expect(guard).toBeLessThan(body.indexOf("await startBackend(dataRootAtStart);"));
  });

  it("le drapeau n'est posé que par le canal de l'accueil, juste avant de démarrer", () => {
    expect(count("charterStartGate.allowForOnboarding()")).toBe(1);
    const handler = at('secureIpc.handle("praxia:start-local-services"');
    const body = main.slice(handler, main.indexOf("\n});", handler));
    expect(body.indexOf("charterStartGate.allowForOnboarding();")).toBeGreaterThan(0);
    expect(body.indexOf("charterStartGate.allowForOnboarding();")).toBeLessThan(
      body.indexOf("return startForOnboarding({ ...localRestoreDeps(), startServices: () => startLocalServices() });"),
    );
  });

  it("le drapeau est remis à zéro à la finalisation de la charte (fin de l'accueil)", () => {
    expect(count("charterStartGate.onboardingFinished()")).toBe(1);
    const reg = at("registerCharterIpc(secureIpc, {");
    const body = main.slice(reg, main.indexOf("\n});", reg));
    expect(body).toContain("onFinalized: () => charterStartGate.onboardingFinished(),");
  });

  it("démarrage automatique : sans charte finalisée, les services sont sautés (ni boîte d'erreur, ni app.quit)", () => {
    const boot = at("const boot = await runBootWithRetry({");
    const branch = main.lastIndexOf("} else if (praxiaStorage !== null", boot);
    const line = main.slice(branch, main.indexOf("\n", branch));
    expect(line).toBe("} else if (praxiaStorage !== null && (await charterStartGate.startAllowed())) {");
    // La branche de refus précède, et ne fait que journaliser.
    const skip = at("} else if (praxiaStorage !== null && !(await charterStartGate.startAllowed())) {");
    expect(skip).toBeLessThan(branch);
    const skipBody = main.slice(skip, branch);
    expect(skipBody).toContain("[startup] charte non finalisée");
    expect(skipBody).not.toContain("app.quit()");
    expect(skipBody).not.toContain("dialog.");
    expect(skipBody).not.toContain("startLocalServices");
  });

  it("déverrouillage : le refus de la garde devient un code pour l'écran de verrouillage", () => {
    const handler = at('secureIpc.handle("praxia:unlock"');
    const body = main.slice(handler, main.indexOf("\n});", handler));
    expect(body).toContain(
      "return unlessRestoreRequired(() => unlessCharterRequired(() => unlessTouchIdCanceled(unlockAndRestartServices)));",
    );
  });

  it("base présente sans clé : le principal le dit à resolveBootKey, et le démarrage automatique ne fait que journaliser", () => {
    const obtain = at("async function obtainDbKey(dataRoot: string | null): Promise<void> {");
    const obtainBody = main.slice(obtain, main.indexOf("\n}", obtain));
    expect(obtainBody).toContain("databaseExists: isDatabaseInitialized(dataRoot),");
    const skip = at("[startup] base présente sans clé");
    const charterSkip = at("} else if (praxiaStorage !== null && !(await charterStartGate.startAllowed())) {");
    const branch = main.lastIndexOf("} else if (", skip);
    expect(branch).toBeLessThan(charterSkip);
    const body = main.slice(branch, charterSkip);
    expect(body).not.toContain("app.quit()");
    expect(body).not.toContain("dialog.");
    expect(body).not.toContain("startLocalServices");
  });
});

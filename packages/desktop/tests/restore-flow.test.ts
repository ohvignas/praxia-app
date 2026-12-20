import { describe, expect, it, vi } from "vitest";

import { RestoreRequiredError, SaltMissingError } from "../electron/auth/db-key";
import { TouchIdNotConfirmedError } from "../electron/auth/os-auth-electron";
import { BootServiceError } from "../electron/boot-retry";
import { DbKeyRejectedError, restoreAndStart, startForOnboarding, type RestoreFlowDeps } from "../electron/restore-flow";

vi.mock("electron", () => ({ safeStorage: {}, systemPreferences: {} }));

const PHRASE = "phrase";

function deps(over: Partial<RestoreFlowDeps> = {}): RestoreFlowDeps {
  return {
    stopServices: vi.fn(async () => undefined),
    restoreKey: vi.fn(async () => undefined),
    startAllowed: vi.fn(async () => true),
    startServices: vi.fn(async () => undefined),
    isRestoreUnverified: vi.fn(async () => true),
    forgetUnverified: vi.fn(async () => undefined),
    log: vi.fn(),
    ...over,
  };
}

describe("restauration par la phrase (processus principal)", () => {
  it("charte finalisée, base ouverte : opened", async () => {
    const d = deps();
    expect(await restoreAndStart(PHRASE, d)).toBe("opened");
    expect(d.restoreKey).toHaveBeenCalledWith(PHRASE);
    expect(d.forgetUnverified).not.toHaveBeenCalled();
  });

  it("charte non finalisée : clé restaurée, services non démarrés (l'accueil les démarrera)", async () => {
    const d = deps({ startAllowed: vi.fn(async () => false) });
    expect(await restoreAndStart(PHRASE, d)).toBe("restored");
    expect(d.startServices).not.toHaveBeenCalled();
  });

  it("Touch ID annulé : services_failed, la clé restaurée (non prouvée) est gardée", async () => {
    const d = deps({ startServices: vi.fn(async () => Promise.reject(new TouchIdNotConfirmedError(new Error("annulé")))) });
    expect(await restoreAndStart(PHRASE, d)).toBe("services_failed");
    expect(d.forgetUnverified).not.toHaveBeenCalled();
    expect(d.stopServices).toHaveBeenCalled();
  });

  it("services en échec (moteur, /health) : services_failed, la clé est gardée", async () => {
    const d = deps({ startServices: vi.fn(async () => Promise.reject(new BootServiceError("health après 15 s"))) });
    expect(await restoreAndStart(PHRASE, d)).toBe("services_failed");
    expect(d.forgetUnverified).not.toHaveBeenCalled();
  });

  it("la base refuse la clé : not_opened, la clé restaurée est retirée", async () => {
    const d = deps({ startServices: vi.fn(async () => Promise.reject(new DbKeyRejectedError())) });
    expect(await restoreAndStart(PHRASE, d)).toBe("not_opened");
    expect(d.forgetUnverified).toHaveBeenCalled();
  });

  it("sel absent : salt_missing, aucun service démarré, rien à retirer", async () => {
    const d = deps({ restoreKey: vi.fn(async () => Promise.reject(new SaltMissingError())) });
    expect(await restoreAndStart(PHRASE, d)).toBe("salt_missing");
    expect(d.startServices).not.toHaveBeenCalled();
    expect(d.forgetUnverified).not.toHaveBeenCalled();
  });
});

describe("démarrage des services par l'accueil (praxia:start-local-services)", () => {
  it("base présente sans clé : restore_required", async () => {
    const d = deps({ startServices: vi.fn(async () => Promise.reject(new RestoreRequiredError())) });
    expect(await startForOnboarding(d)).toEqual({ ready: false, reason: "restore_required" });
  });

  it("clé restaurée non prouvée que la base refuse (phrase d'un autre coffre) : clé retirée, restore_required", async () => {
    const d = deps({ startServices: vi.fn(async () => Promise.reject(new DbKeyRejectedError())) });
    expect(await startForOnboarding(d)).toEqual({ ready: false, reason: "restore_required" });
    expect(d.forgetUnverified).toHaveBeenCalled();
  });

  it("clé prouvée que la base refuse : rien n'est retiré, l'erreur remonte", async () => {
    const d = deps({ isRestoreUnverified: vi.fn(async () => false), startServices: vi.fn(async () => Promise.reject(new DbKeyRejectedError())) });
    await expect(startForOnboarding(d)).rejects.toBeInstanceOf(DbKeyRejectedError);
    expect(d.forgetUnverified).not.toHaveBeenCalled();
  });

  it("autre échec avec une clé non prouvée (Touch ID annulé) : la clé est gardée, l'erreur remonte (« Réessayer »)", async () => {
    const d = deps({ startServices: vi.fn(async () => Promise.reject(new TouchIdNotConfirmedError(new Error("annulé")))) });
    await expect(startForOnboarding(d)).rejects.toBeInstanceOf(TouchIdNotConfirmedError);
    expect(d.forgetUnverified).not.toHaveBeenCalled();
  });

  it("succès : résultat des services", async () => {
    const d = deps({ startServices: vi.fn(async () => ({ ready: true as const })) as never });
    expect(await startForOnboarding(d)).toEqual({ ready: true });
  });
});

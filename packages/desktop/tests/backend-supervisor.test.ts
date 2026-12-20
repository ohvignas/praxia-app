import { describe, expect, it, vi } from "vitest";

import {
  BACKEND_DOWN_DIALOG,
  MAX_BACKEND_CRASH_RESTARTS,
  decideBackendExit,
  runBackendDownPrompt,
} from "../electron/backend-supervisor";

describe("decideBackendExit", () => {
  it("arrêt volontaire (verrou, réglages, quit) → rien", () => {
    expect(decideBackendExit({ unexpected: false, restartsSoFar: 0 })).toEqual({ kind: "ignore" });
  });

  it("mort inattendue → relance avec backoff exponentiel 1 s, 2 s, 4 s…", () => {
    expect(decideBackendExit({ unexpected: true, restartsSoFar: 0 })).toEqual({ kind: "restart", delayMs: 1000 });
    expect(decideBackendExit({ unexpected: true, restartsSoFar: 1 })).toEqual({ kind: "restart", delayMs: 2000 });
    expect(decideBackendExit({ unexpected: true, restartsSoFar: 4 })).toEqual({ kind: "restart", delayMs: 16_000 });
  });

  it("échec de migration signalé par le serveur → pas de relance auto (la boîte de démarrage affiche son message)", () => {
    expect(decideBackendExit({ unexpected: true, restartsSoFar: 0, migrationFailed: true })).toEqual({ kind: "ignore" });
    expect(decideBackendExit({ unexpected: true, restartsSoFar: 0, migrationFailed: false })).toEqual({
      kind: "restart",
      delayMs: 1000,
    });
  });

  it("relances épuisées → abandon, pour prévenir l'utilisateur au lieu d'un échec muet", () => {
    expect(decideBackendExit({ unexpected: true, restartsSoFar: MAX_BACKEND_CRASH_RESTARTS })).toEqual({
      kind: "give-up",
    });
  });

  it("le message d'abandon est clair et propose de relancer", () => {
    expect(BACKEND_DOWN_DIALOG.buttons[0]).toBe("Relancer le moteur");
    expect(BACKEND_DOWN_DIALOG.message).toMatch(/moteur de Praxia s'est arrêté/);
    expect(BACKEND_DOWN_DIALOG.detail).toMatch(/vos dossiers ne sont pas perdus/i);
  });
});

describe("runBackendDownPrompt", () => {
  const base = () => ({
    isQuitting: vi.fn(() => false),
    hasDbKey: vi.fn(() => true),
    isBackendRunning: vi.fn(() => false),
    showDialog: vi.fn(async () => 0),
    start: vi.fn(async () => true),
    waitHealthy: vi.fn(async () => true),
    resetRestarts: vi.fn(),
  });

  it("« Relancer » → redémarre, attend /health, puis remet le compteur à zéro", async () => {
    const d = base();
    await expect(runBackendDownPrompt(d)).resolves.toBe("restarted");
    expect(d.start).toHaveBeenCalledOnce();
    expect(d.resetRestarts).toHaveBeenCalledOnce();
  });

  it("« Plus tard » → aucune relance", async () => {
    const d = { ...base(), showDialog: vi.fn(async () => 1) };
    await expect(runBackendDownPrompt(d)).resolves.toBe("later");
    expect(d.start).not.toHaveBeenCalled();
  });

  it("quit pendant que la boîte est ouverte → pas de backend orphelin", async () => {
    const d = base();
    d.showDialog.mockImplementation(async () => {
      d.isQuitting.mockReturnValue(true);
      return 0;
    });
    await expect(runBackendDownPrompt(d)).resolves.toBe("skipped");
    expect(d.start).not.toHaveBeenCalled();
  });

  it("verrou (clé effacée) pendant la boîte → pas de relance muette", async () => {
    const d = base();
    d.showDialog.mockImplementation(async () => {
      d.hasDbKey.mockReturnValue(false);
      return 0;
    });
    await expect(runBackendDownPrompt(d)).resolves.toBe("skipped");
    expect(d.start).not.toHaveBeenCalled();
  });

  it("app verrouillée ou en train de quitter → pas de boîte du tout", async () => {
    const d = { ...base(), hasDbKey: vi.fn(() => false) };
    await expect(runBackendDownPrompt(d)).resolves.toBe("skipped");
    expect(d.showDialog).not.toHaveBeenCalled();
  });

  it("jamais deux boîtes empilées", async () => {
    let release: (n: number) => void = () => {};
    const first = base();
    first.showDialog.mockImplementation(() => new Promise<number>((r) => (release = r)));
    const p1 = runBackendDownPrompt(first);
    const second = base();
    await expect(runBackendDownPrompt(second)).resolves.toBe("skipped");
    expect(second.showDialog).not.toHaveBeenCalled();
    release(1);
    await expect(p1).resolves.toBe("later");
  });

  it("relance qui ne répond pas → « failed », compteur intact", async () => {
    const d = { ...base(), waitHealthy: vi.fn(async () => false) };
    await expect(runBackendDownPrompt(d)).resolves.toBe("failed");
    expect(d.resetRestarts).not.toHaveBeenCalled();
  });
});

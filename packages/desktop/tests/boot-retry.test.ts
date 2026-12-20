import { describe, expect, it, vi } from "vitest";

import {
  BootServiceError,
  backendHealthTimeoutMs,
  isRetriableBootError,
  runBootWithRetry,
  startupRetryDialogOptions,
} from "../electron/boot-retry";

describe("backendHealthTimeoutMs", () => {
  it("allonge l'attente de /health à chaque tentative, plafonnée", () => {
    expect(backendHealthTimeoutMs(0)).toBe(15_000);
    expect(backendHealthTimeoutMs(1)).toBe(30_000);
    expect(backendHealthTimeoutMs(2)).toBe(60_000);
    expect(backendHealthTimeoutMs(9)).toBe(60_000);
  });
});

describe("runBootWithRetry", () => {
  it("réessaie une fois tout seul avant de demander quoi que ce soit", async () => {
    const run = vi
      .fn<(attempt: number) => Promise<void>>()
      .mockRejectedValueOnce(new Error("health 15 s"))
      .mockResolvedValueOnce(undefined);
    const askRetry = vi.fn(async () => false);

    const result = await runBootWithRetry({ run, askRetry });

    expect(result).toEqual({ ok: true });
    expect(run.mock.calls.map((c) => c[0])).toEqual([0, 1]);
    expect(askRetry).not.toHaveBeenCalled();
  });

  it("après l'essai auto raté, propose Réessayer et relance si accepté", async () => {
    const run = vi
      .fn<(attempt: number) => Promise<void>>()
      .mockRejectedValueOnce(new Error("a"))
      .mockRejectedValueOnce(new Error("b"))
      .mockResolvedValueOnce(undefined);
    const askRetry = vi.fn(async () => true);

    const result = await runBootWithRetry({ run, askRetry });

    expect(result).toEqual({ ok: true });
    expect(run.mock.calls.map((c) => c[0])).toEqual([0, 1, 2]);
    expect(askRetry).toHaveBeenCalledTimes(1);
    expect(String(askRetry.mock.calls[0]?.[0])).toContain("b");
  });

  it("rend l'erreur seulement quand l'utilisateur choisit Quitter", async () => {
    const err = new Error("toujours KO");
    const run = vi.fn(async () => {
      throw err;
    });
    const askRetry = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const result = await runBootWithRetry({ run, askRetry });

    expect(result).toEqual({ ok: false, error: err, reason: "user-quit" });
    expect(run).toHaveBeenCalledTimes(3);
    expect(askRetry).toHaveBeenCalledTimes(2);
  });

  it("n'insiste pas sur une erreur non récupérable (binaire manquant)", async () => {
    const err = new Error("binaire absent");
    const run = vi.fn(async () => {
      throw err;
    });
    const askRetry = vi.fn(async () => true);

    const result = await runBootWithRetry({ run, askRetry, isRetriable: (e) => e !== err });

    expect(result).toEqual({ ok: false, error: err, reason: "fatal" });
    expect(run).toHaveBeenCalledTimes(1);
    expect(askRetry).not.toHaveBeenCalled();
  });
});

describe("startupRetryDialogOptions", () => {
  it("propose Réessayer par défaut et Quitter en annulation", () => {
    const opts = startupRetryDialogOptions("Impossible de joindre /health");
    expect(opts.buttons).toEqual(["Réessayer", "Quitter"]);
    expect(opts.defaultId).toBe(0);
    expect(opts.cancelId).toBe(1);
    expect(opts.detail).toContain("Impossible de joindre /health");
  });
});

describe("isRetriableBootError", () => {
  it("ne réessaie que les échecs de démarrage des services", () => {
    expect(isRetriableBootError(new BootServiceError("health 15 s"))).toBe(true);
    // Touch ID annulé / clé indéchiffrable : réessayer ne change rien.
    expect(isRetriableBootError(new Error("Touch ID refusé"))).toBe(false);
    expect(isRetriableBootError("x")).toBe(false);
  });
});

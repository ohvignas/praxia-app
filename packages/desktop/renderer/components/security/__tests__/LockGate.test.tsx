import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { LockGate } from "../LockGate";

type LockedCallback = () => void;

type UnlockResult =
  | { ready: true }
  | { ready: false; canceled: true }
  | { ready: false; reason: "charter_required" }
  | { ready: false; reason: "restore_required" };

function setBridge(overrides: { unlock?: () => Promise<UnlockResult> } = {}) {
  const callbacks: LockedCallback[] = [];
  const bridge = {
    onLocked: vi.fn((cb: LockedCallback) => {
      callbacks.push(cb);
      return () => {
        const i = callbacks.indexOf(cb);
        if (i >= 0) callbacks.splice(i, 1);
      };
    }),
    unlock: vi.fn(overrides.unlock ?? ((): Promise<UnlockResult> => Promise.resolve({ ready: true }))),
  };
  (window as unknown as { praxia?: unknown }).praxia = bridge;
  return { bridge, emitLocked: () => callbacks.forEach((cb) => cb()) };
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: unknown }).praxia;
  vi.restoreAllMocks();
});

describe("LockGate", () => {
  it("rend les enfants sans bridge (dev navigateur / tests)", () => {
    delete (window as unknown as { praxia?: unknown }).praxia;
    render(
      <LockGate>
        <div>app-content</div>
      </LockGate>,
    );
    expect(screen.getByText("app-content")).toBeTruthy();
  });

  it("rend les enfants tant que praxia:locked n'a pas été reçu", () => {
    setBridge();
    render(
      <LockGate>
        <div>app-content</div>
      </LockGate>,
    );
    expect(screen.getByText("app-content")).toBeTruthy();
    expect(screen.queryByText(/verrouillée/i)).toBeNull();
  });

  it("affiche l'écran de verrouillage à l'événement locked (les enfants disparaissent)", async () => {
    const { emitLocked } = setBridge();
    render(
      <LockGate>
        <div>app-content</div>
      </LockGate>,
    );
    emitLocked();
    await waitFor(() => expect(screen.getByText(/session verrouillée/i)).toBeTruthy());
    expect(screen.queryByText("app-content")).toBeNull();
  });

  it("déverrouille via le bouton : appelle unlock puis ré-affiche l'app", async () => {
    const { bridge, emitLocked } = setBridge();
    render(
      <LockGate>
        <div>app-content</div>
      </LockGate>,
    );
    emitLocked();
    await waitFor(() => expect(screen.getByText(/session verrouillée/i)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /déverrouiller/i }));
    await waitFor(() => expect(screen.getByText("app-content")).toBeTruthy());
    expect(bridge.unlock).toHaveBeenCalledTimes(1);
  });

  it("annulation de Touch ID signalée par le processus principal : reste verrouillé, sans message d'erreur", async () => {
    const { bridge, emitLocked } = setBridge({ unlock: () => Promise.resolve({ ready: false, canceled: true }) });
    render(
      <LockGate>
        <div>app-content</div>
      </LockGate>,
    );
    emitLocked();
    await waitFor(() => expect(screen.getByText(/session verrouillée/i)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /déverrouiller/i }));
    await waitFor(() => expect(bridge.unlock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: /déverrouiller/i }).disabled).toBe(false));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("app-content")).toBeNull();
  });

  it("Touch ID refermé : ligne neutre sous le bouton (pas une alerte), effacée au déverrouillage suivant", async () => {
    let answer: UnlockResult = { ready: false, canceled: true };
    const { emitLocked } = setBridge({ unlock: () => Promise.resolve(answer) });
    render(
      <LockGate>
        <div>app-content</div>
      </LockGate>,
    );
    emitLocked();
    await waitFor(() => expect(screen.getByText(/session verrouillée/i)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /déverrouiller/i }));
    const line = await screen.findByText("Touch ID n'a pas confirmé. La session reste verrouillée.");
    expect(line.getAttribute("role")).toBe("status");
    expect(screen.queryByRole("alert")).toBeNull();
    answer = { ready: true };
    fireEvent.click(screen.getByRole("button", { name: /déverrouiller/i }));
    await waitFor(() => expect(screen.getByText("app-content")).toBeTruthy());
    emitLocked();
    await waitFor(() => expect(screen.getByText(/session verrouillée/i)).toBeTruthy());
    expect(screen.queryByText(/Touch ID n'a pas confirmé/)).toBeNull();
  });

  it("base sans clé sur ce Mac (code restore_required) : retour à la porte (restauration), jamais l'app", async () => {
    const onCharterRequired = vi.fn();
    const { emitLocked } = setBridge({ unlock: () => Promise.resolve({ ready: false, reason: "restore_required" }) });
    render(
      <LockGate onCharterRequired={onCharterRequired}>
        <div>app-content</div>
      </LockGate>,
    );
    emitLocked();
    fireEvent.click(await screen.findByRole("button", { name: "Déverrouiller" }));
    await waitFor(() => expect(onCharterRequired).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("app-content")).toBeNull();
    expect(screen.queryByText(/Touch ID n'a pas confirmé/)).toBeNull();
  });

  // I1 : hors accueil, le principal refuse de démarrer les services tant que la charte n'est pas finalisée.
  it("charte non finalisée (code charter_required) : retour à l'accueil, jamais l'app, pas de faux message Touch ID", async () => {
    const onCharterRequired = vi.fn();
    const { emitLocked } = setBridge({ unlock: () => Promise.resolve({ ready: false, reason: "charter_required" }) });
    render(
      <LockGate onCharterRequired={onCharterRequired}>
        <div>app-content</div>
      </LockGate>,
    );
    emitLocked();
    fireEvent.click(await screen.findByRole("button", { name: "Déverrouiller" }));
    await waitFor(() => expect(onCharterRequired).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("app-content")).toBeNull();
    expect(screen.queryByText(/Touch ID n'a pas confirmé/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("le texte du système n'est plus interprété : une erreur, même « Canceled by user. », reste une erreur", async () => {
    const { emitLocked } = setBridge({
      unlock: () => Promise.reject(new Error("Error invoking remote method 'praxia:unlock': Error: Canceled by user.")),
    });
    render(
      <LockGate>
        <div>app-content</div>
      </LockGate>,
    );
    emitLocked();
    await waitFor(() => expect(screen.getByText(/session verrouillée/i)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /déverrouiller/i }));
    await waitFor(() => expect(screen.getByText("Déverrouillage impossible. Réessayez.")).toBeTruthy());
  });

  it("échec d'unlock : reste verrouillé et affiche une erreur lisible, jamais le message de l'IPC", async () => {
    const { emitLocked } = setBridge({
      unlock: () => Promise.reject(new Error("Error invoking remote method 'praxia:unlock': Error: keychain item not found")),
    });
    render(
      <LockGate>
        <div>app-content</div>
      </LockGate>,
    );
    emitLocked();
    await waitFor(() => expect(screen.getByText(/session verrouillée/i)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /déverrouiller/i }));
    await waitFor(() => expect(screen.getByText("Déverrouillage impossible. Réessayez.")).toBeTruthy());
    expect(screen.queryByText(/invoking remote method|keychain/)).toBeNull();
    expect(screen.queryByText("app-content")).toBeNull();
  });
});

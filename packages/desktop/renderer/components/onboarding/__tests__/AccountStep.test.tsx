import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { AccountStep } from "../steps/AccountStep";
import type { PraxiaBridge } from "../../../praxia-bridge.d";

type BridgePartial = Partial<PraxiaBridge>;

function installBridge(bridge: BridgePartial) {
  (window as unknown as { praxia?: BridgePartial }).praxia = bridge;
}

beforeEach(() => {
  delete (window as unknown as { praxia?: BridgePartial }).praxia;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: BridgePartial }).praxia;
  vi.restoreAllMocks();
});

describe("AccountStep", () => {
  it("rend les 2 modes : Se connecter (défaut) et J'ai une clé de licence", () => {
    installBridge({});
    render(<AccountStep onActivated={vi.fn()} />);

    expect(screen.getByRole("button", { name: "Se connecter" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "J'ai une clé de licence" })).not.toBeNull();
    // Mode login par défaut : champs email + mot de passe visibles.
    expect(screen.getByLabelText(/Email/i)).not.toBeNull();
    expect(screen.getByLabelText(/Mot de passe/i)).not.toBeNull();
  });

  it("submit login → loginAndActivateLicense appelé → succès affiche « Licence activée » + onActivated", async () => {
    const loginAndActivateLicense = vi
      .fn()
      .mockResolvedValue({ ok: true, cabinetName: "Cabinet Exemple" });
    installBridge({ loginAndActivateLicense });
    const onActivated = vi.fn();
    render(<AccountStep onActivated={onActivated} />);

    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: "a@b.fr" } });
    fireEvent.change(screen.getByLabelText(/Mot de passe/i), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: /Connecter et activer/i }));

    await waitFor(() => expect(screen.getByText(/Licence activée/i)).not.toBeNull());
    expect(loginAndActivateLicense).toHaveBeenCalledWith("a@b.fr", "secret", undefined);
    expect(onActivated).toHaveBeenCalledTimes(1);
  });

  it("erreur totp_required → le champ code 2FA apparaît", async () => {
    const loginAndActivateLicense = vi.fn().mockResolvedValue({ ok: false, error: "totp_required" });
    installBridge({ loginAndActivateLicense });
    render(<AccountStep onActivated={vi.fn()} />);

    expect(screen.queryByLabelText(/Code de vérification/i)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: "a@b.fr" } });
    fireEvent.change(screen.getByLabelText(/Mot de passe/i), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: /Connecter et activer/i }));

    await waitFor(() => expect(screen.getByLabelText(/Code de vérification/i)).not.toBeNull());
  });

  it("erreur invalid_credentials → message humain", async () => {
    const loginAndActivateLicense = vi
      .fn()
      .mockResolvedValue({ ok: false, error: "invalid_credentials" });
    installBridge({ loginAndActivateLicense });
    render(<AccountStep onActivated={vi.fn()} />);

    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: "a@b.fr" } });
    fireEvent.change(screen.getByLabelText(/Mot de passe/i), { target: { value: "oops" } });
    fireEvent.click(screen.getByRole("button", { name: /Connecter et activer/i }));

    await waitFor(() =>
      expect(screen.getByText(/Email ou mot de passe incorrect/i)).not.toBeNull(),
    );
  });

  it("mode clé → activateLicense(key)", async () => {
    const activateLicense = vi.fn().mockResolvedValue({
      valid: true,
      status: "active",
      offlineGrace: false,
      updatesAllowed: true,
      tier: "standard",
    });
    installBridge({ activateLicense });
    const onActivated = vi.fn();
    render(<AccountStep onActivated={onActivated} />);

    fireEvent.click(screen.getByRole("button", { name: "J'ai une clé de licence" }));
    fireEvent.change(screen.getByLabelText(/Clé de licence/i), { target: { value: "lic_abc" } });
    fireEvent.click(screen.getByRole("button", { name: /Activer la licence/i }));

    await waitFor(() => expect(activateLicense).toHaveBeenCalledWith("lic_abc"));
    await waitFor(() => expect(onActivated).toHaveBeenCalledTimes(1));
  });

  it("aucun « Passer » dans l'étape elle-même (le raccourci de développement est dans le pied du wizard)", () => {
    installBridge({});
    render(<AccountStep onActivated={vi.fn()} />);
    expect(screen.getByText(/Sans licence, la recherche juridique en ligne reste désactivée/i)).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Passer" })).toBeNull();
  });

  it("compte requis (production) : raison écrite, aucune promesse « plus tard »", () => {
    installBridge({});
    render(<AccountStep onActivated={vi.fn()} accountRequired />);
    expect(screen.getByTestId("onboarding-blocked-reason").textContent).toBe("Un compte Praxia est nécessaire pour continuer.");
    expect(screen.queryByText(/plus tard dans Réglages/)).toBeNull();
    expect(screen.getByRole("button", { name: /Créer un compte sur praxia\.illith\.com/ })).not.toBeNull();
  });
});

describe("AccountStep : sans licence", () => {
  it("dit ce que la licence change, sans contredire la bibliothèque en ligne", () => {
    installBridge({});
    render(<AccountStep onActivated={vi.fn()} />);
    expect(screen.getByText(/Sans licence, la recherche juridique en ligne reste désactivée\./)).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/ne peut pas être téléchargée/);
  });
});

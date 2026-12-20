import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import type { PraxiaBridge } from "../../../praxia-bridge.d";
import { LicenseSection } from "../LicenseSection";

afterEach(() => {
  cleanup();
  delete (window as { praxia?: PraxiaBridge }).praxia;
});

describe("LicenseSection", () => {
  it("licence inactive : montre le formulaire de connexion", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve({ valid: false } as never),
    };
    render(<LicenseSection />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Connecter et activer/ })).toBeTruthy());
    expect(screen.queryByText(/Licence active sur ce Mac/)).toBeNull();
  });

  it("licence déjà active à l'arrivée : état actif, pas de formulaire", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve({ valid: true } as never),
    };
    render(<LicenseSection />);
    await waitFor(() => expect(screen.getByText(/Licence active sur ce Mac/)).toBeTruthy());
    expect(screen.queryByRole("button", { name: /Connecter et activer/ })).toBeNull();
  });

  it("connexion réussie : active la licence ET lance le téléchargement du pack (FR + install)", async () => {
    const setJur = vi.fn(() => Promise.resolve({} as never));
    const install = vi.fn(() => Promise.resolve({} as never));
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve({ valid: false } as never),
      loginAndActivateLicense: () => Promise.resolve({ ok: true, cabinetName: "Cabinet Test" } as never),
      getLegalKnowledgeStatus: () => Promise.resolve({ pack: { status: "not_installed" } } as never),
      setLegalJurisdiction: setJur,
      installLegalKnowledge: install,
    };
    render(<LicenseSection />);
    await waitFor(() => screen.getByRole("button", { name: /Connecter et activer/ }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@b.fr" } });
    fireEvent.change(screen.getByLabelText("Mot de passe"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: /Connecter et activer/ }));

    await waitFor(() => expect(screen.getByText(/Licence active sur ce Mac/)).toBeTruthy());
    await waitFor(() => expect(setJur).toHaveBeenCalledWith("FR"));
    expect(install).toHaveBeenCalled();
    expect(screen.getByText(/Téléchargement de la bibliothèque juridique lancé/)).toBeTruthy();
  });

  it("bibliothèque en ligne en service : l'activation enregistre FR sans rien télécharger", async () => {
    const setJur = vi.fn(() => Promise.resolve({} as never));
    const install = vi.fn(() => Promise.resolve({} as never));
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve({ valid: false } as never),
      loginAndActivateLicense: () => Promise.resolve({ ok: true, cabinetName: "Cabinet Test" } as never),
      getLegalKnowledgeStatus: () => Promise.resolve({ pack: { status: "not_installed" } } as never),
      getLegalApiHealth: () => Promise.resolve({ kind: "offline", checkedAt: "2026-11-21T00:00:00.000Z" } as never),
      setLegalJurisdiction: setJur,
      installLegalKnowledge: install,
    };
    render(<LicenseSection />);
    await waitFor(() => screen.getByRole("button", { name: /Connecter et activer/ }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@b.fr" } });
    fireEvent.change(screen.getByLabelText("Mot de passe"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: /Connecter et activer/ }));

    await waitFor(() => expect(screen.getByText(/Licence active sur ce Mac/)).toBeTruthy());
    await waitFor(() => expect(setJur).toHaveBeenCalledWith("FR"));
    expect(install).not.toHaveBeenCalled();
    expect(screen.queryByText(/Téléchargement de la bibliothèque juridique lancé/)).toBeNull();
  });

  it("clé de licence valide : active + lance le pack", async () => {
    const install = vi.fn(() => Promise.resolve({} as never));
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve({ valid: false } as never),
      activateLicense: () => Promise.resolve({ valid: true } as never),
      getLegalKnowledgeStatus: () => Promise.resolve({ pack: { status: "not_installed" } } as never),
      setLegalJurisdiction: () => Promise.resolve({} as never),
      installLegalKnowledge: install,
    };
    render(<LicenseSection />);
    await waitFor(() => screen.getByRole("button", { name: /Se connecter/ }));
    fireEvent.click(screen.getByRole("button", { name: /J'ai une clé de licence/ }));
    fireEvent.change(screen.getByLabelText(/Clé de licence/), { target: { value: "lic_abc" } });
    fireEvent.click(screen.getByRole("button", { name: /Activer la licence/ }));

    await waitFor(() => expect(screen.getByText(/Licence active sur ce Mac/)).toBeTruthy());
    expect(install).toHaveBeenCalled();
  });
});

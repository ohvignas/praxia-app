import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PraxiaBridge } from "../../../praxia-bridge.d";

// Appariement « poste client » simulé : le vrai parcours d'appariement est testé à part (UsageModeStep).
vi.mock("../steps/UsageModeStep", () => ({
  UsageModeStep: ({ onStandalone, onClientPaired }: { onStandalone: () => void; onClientPaired: () => void }) => (
    <div>
      <button type="button" onClick={onStandalone}>
        stub-autonome
      </button>
      <button type="button" onClick={onClientPaired}>
        stub-client
      </button>
    </div>
  ),
}));

import { OnboardingWizard } from "../OnboardingWizard";
import { acceptCharterInWizard } from "./charter-test-helpers";

function bridge(status: string): PraxiaBridge {
  return {
    getStorageInfo: vi.fn().mockResolvedValue({ configured: true, dataRoot: "/d", totalRamGb: 16 }),
    chooseStorage: vi.fn().mockResolvedValue({ configured: true }),
    getLegalKnowledgeStatus: vi.fn().mockResolvedValue({ pack: null }),
    setLegalJurisdiction: vi.fn().mockResolvedValue({}),
    installLegalKnowledge: vi.fn().mockResolvedValue({ status: "skipped" }),
    startLocalServices: vi.fn().mockResolvedValue({ ready: true }),
    ensureDefaultModel: vi.fn().mockResolvedValue({ status: "installed", model: "m", displayName: "M" }),
    onModelInstallProgress: vi.fn().mockReturnValue(() => {}),
    getSetupMnemonic: vi.fn().mockResolvedValue("alpha bravo charlie"),
    getSetupMnemonicStatus: vi.fn().mockResolvedValue(status),
    ackSetupMnemonic: vi.fn().mockResolvedValue(undefined),
    saveRecoveryPhrase: vi.fn().mockResolvedValue({ saved: false }),
    activateLicense: vi.fn().mockResolvedValue({ valid: true, status: "active", offlineGrace: false, updatesAllowed: true }),
    getLicenseStatus: vi.fn().mockResolvedValue({ valid: true, status: "active", offlineGrace: false, updatesAllowed: true }),
  } as unknown as PraxiaBridge;
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
});

async function reachClientCharter() {
  fireEvent.click(screen.getByText("C'est parti"));
  await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Votre compte"));
  fireEvent.click(screen.getByRole("button", { name: "Passer" }));
  fireEvent.click(await screen.findByText("stub-autonome"));
  const nav = screen.getByRole("navigation", { name: "Étapes" });
  fireEvent.click(within(nav).getByText("Mode d'utilisation"));
  fireEvent.click(await screen.findByText("stub-client"));
  await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Charte"));
}

describe("bascule « autonome » → « client » avec une phrase en attente", () => {
  it("phrase en attente : « Plus tard » n'est pas proposé (l'accueil ne se termine pas)", async () => {
    const onComplete = vi.fn();
    (window as unknown as { praxia?: PraxiaBridge }).praxia = bridge("pending");
    render(<OnboardingWizard onComplete={onComplete} />);
    await reachClientCharter();
    expect(screen.queryByRole("button", { name: "Plus tard" })).toBeNull();
  });

  it("aucune phrase en attente (poste client sans coffre) : charte acceptée, « Plus tard » termine l'accueil", async () => {
    const onComplete = vi.fn();
    (window as unknown as { praxia?: PraxiaBridge }).praxia = bridge("absent");
    render(<OnboardingWizard onComplete={onComplete} />);
    await reachClientCharter();
    expect(screen.queryByRole("button", { name: "Plus tard" })).toBeNull();
    await acceptCharterInWizard();
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Prêt"));
    fireEvent.click(await screen.findByRole("button", { name: "Plus tard" }));
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("none"));
  });
});

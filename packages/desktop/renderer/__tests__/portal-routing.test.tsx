import { describe, it, expect, afterEach, vi } from "vitest";
import { render, fireEvent, waitFor, cleanup, screen } from "@testing-library/react";

import { BillingSection } from "../routes/settings/BillingSection";
import { MembersSection } from "../routes/settings/MembersSection";
import { ActivateLicense } from "../components/licensing/ActivateLicense";
import type { PraxiaBridge } from "../praxia-bridge.d";

// BillingSection lit la liste des membres via le backend local : mock vide (déterministe, pas de backend en test).
vi.mock("@/lib/api/members", () => ({
  listMembers: () => Promise.resolve({ data: [] }),
}));

function setBridge(over: Partial<PraxiaBridge>) {
  (window as unknown as { praxia?: Partial<PraxiaBridge> }).praxia = over;
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: unknown }).praxia;
  vi.restoreAllMocks();
});

describe("App desktop → portail : achat siège / invite / abonnement", () => {
  it("BillingSection : 'Acheter un siège' ouvre le portail /compte", async () => {
    const openPortal = vi.fn(() => Promise.resolve({ opened: true as const }));
    setBridge({
      openPortal,
      getLicenseStatus: () =>
        Promise.resolve({ valid: true, status: "active", offlineGrace: false, updatesAllowed: true, tier: "standard", seat: 1 }),
      getAccountIdentity: () => Promise.resolve({ email: "boss@x.test", seat: 1, status: "active" }),
    });

    render(<BillingSection />);
    const [firstBtn] = await screen.findAllByRole("button", { name: /Acheter un siège/i });
    if (!firstBtn) throw new Error("Bouton 'Acheter un siège' absent");
    fireEvent.click(firstBtn);
    await waitFor(() => expect(openPortal).toHaveBeenCalledWith("/compte"));
  });

  it("MembersSection : 'Inviter le membre' ouvre le portail /compte (vrai siège + licence email)", async () => {
    const openPortal = vi.fn(() => Promise.resolve({ opened: true as const }));
    setBridge({ openPortal });

    render(<MembersSection />);
    fireEvent.click(screen.getByRole("button", { name: /Inviter le membre/i }));
    await waitFor(() => expect(openPortal).toHaveBeenCalledWith("/compte"));
  });

  it("ActivateLicense (sans licence) : 'S'abonner' ouvre la page tarifs du portail", async () => {
    const openPortal = vi.fn(() => Promise.resolve({ opened: true as const }));
    setBridge({
      openPortal,
      activateLicense: () =>
        Promise.resolve({ valid: false, status: "invalid", offlineGrace: false, updatesAllowed: false, tier: "standard" }),
    });

    render(<ActivateLicense onActivated={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /S'abonner/i }));
    await waitFor(() => expect(openPortal).toHaveBeenCalledWith("/#tarifs"));
  });
});

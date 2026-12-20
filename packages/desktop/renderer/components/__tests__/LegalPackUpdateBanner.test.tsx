import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { LegalPackUpdateBanner } from "../LegalPackUpdateBanner";
import type { LegalPackUpdateAvailable, PraxiaBridge } from "../../praxia-bridge.d";

type UpdateCb = (info: LegalPackUpdateAvailable) => void;

function setBridge(over: Partial<PraxiaBridge>): void {
  (window as unknown as { praxia?: Partial<PraxiaBridge> }).praxia = over;
}

beforeEach(() => {
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
  vi.restoreAllMocks();
});

describe("LegalPackUpdateBanner", () => {
  it("ne rend rien tant qu'aucune mise à jour n'est signalée", () => {
    setBridge({ onLegalPackUpdateAvailable: vi.fn().mockReturnValue(() => {}) });
    const { container } = render(<LegalPackUpdateBanner />);
    expect(container.firstChild).toBeNull();
  });

  it("affiche le bandeau et appelle installLegalKnowledge au clic", async () => {
    let captured: UpdateCb | null = null;
    const install = vi.fn().mockResolvedValue({ status: "current" });
    setBridge({
      onLegalPackUpdateAvailable: vi.fn((cb: UpdateCb) => {
        captured = cb;
        return () => {};
      }),
      installLegalKnowledge: install,
    });

    render(<LegalPackUpdateBanner />);
    expect(captured).not.toBeNull();

    captured!({ jurisdictionId: "FR", targetVersion: "2026.06.02", totalBytes: 5_000_000_000 });

    expect(await screen.findByText(/Mise à jour de la base juridique disponible/)).not.toBeNull();
    expect(screen.getByText(/v2026\.06\.02/)).not.toBeNull();
    // Espace insécable exigée (le normaliseur de Testing Library la change en espace ordinaire : comparaison brute).
    expect(screen.getByText(/~4,7\sGo/).textContent).toContain("~4,7\u00a0Go");

    fireEvent.click(screen.getByRole("button", { name: "Installer" }));
    expect(install).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("se désabonne au démontage", () => {
    const unsubscribe = vi.fn();
    setBridge({ onLegalPackUpdateAvailable: vi.fn().mockReturnValue(unsubscribe) });
    const { unmount } = render(<LegalPackUpdateBanner />);
    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

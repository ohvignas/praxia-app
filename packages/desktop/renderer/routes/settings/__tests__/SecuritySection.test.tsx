import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { SecuritySection } from "../SecuritySection";
import type { PraxiaBridge, SecurityState } from "../../../praxia-bridge.d";

function setBridge(over: Partial<PraxiaBridge>): void {
  (window as unknown as { praxia?: Partial<PraxiaBridge> }).praxia = over;
}

const baseState: SecurityState = {
  biometricAvailable: true,
  autoLockEnabled: false,
  idleLockMinutes: 15,
  defaultIdleLockMinutes: 15,
};

beforeEach(() => {
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
  vi.restoreAllMocks();
});

describe("SecuritySection", () => {
  it("affiche « Sécurité indisponible » sans le pont natif", () => {
    render(<SecuritySection />);
    expect(screen.getByText(/Sécurité indisponible/)).not.toBeNull();
  });

  it("désactivé par défaut : interrupteur off et délai grisé", async () => {
    setBridge({
      getSecurityState: vi.fn().mockResolvedValue(baseState),
      setAutoLockEnabled: vi.fn(),
      setIdleLock: vi.fn(),
    });
    render(<SecuritySection />);
    const sw = await screen.findByRole("switch", { name: /verrouillage automatique/i });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    const select = screen.getByLabelText("Délai de verrouillage automatique");
    expect(select.hasAttribute("disabled")).toBe(true);
  });

  it("activer : appelle setAutoLockEnabled(true) et coche l'interrupteur", async () => {
    const setEnabled = vi.fn().mockResolvedValue({ autoLockEnabled: true });
    setBridge({
      getSecurityState: vi.fn().mockResolvedValue(baseState),
      setAutoLockEnabled: setEnabled,
      setIdleLock: vi.fn(),
    });
    render(<SecuritySection />);
    const sw = await screen.findByRole("switch", { name: /verrouillage automatique/i });
    fireEvent.click(sw);
    expect(setEnabled).toHaveBeenCalledWith(true);
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: /verrouillage automatique/i }).getAttribute("aria-checked"),
      ).toBe("true"),
    );
  });
});

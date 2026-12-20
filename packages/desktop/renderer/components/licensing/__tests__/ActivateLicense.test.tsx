import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ActivateLicense } from "../ActivateLicense";
import type { LicenseActivationResult } from "../../../praxia-bridge";

function mockBridge(activate: (key: string) => Promise<LicenseActivationResult>) {
  (window as unknown as { praxia?: unknown }).praxia = {
    activateLicense: vi.fn(activate),
    getLicenseStatus: vi.fn(),
  };
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: unknown }).praxia;
  vi.restoreAllMocks();
});

async function submitKey(value: string) {
  fireEvent.change(screen.getByLabelText("Clé de licence"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: /activer/i }));
}

describe("ActivateLicense", () => {
  it("calls onActivated on a valid result", async () => {
    mockBridge(() => Promise.resolve({ valid: true, status: "active", offlineGrace: false, updatesAllowed: true, tier: "standard" }));
    const onActivated = vi.fn();
    render(<ActivateLicense onActivated={onActivated} />);
    await submitKey("lic_xyz");
    await waitFor(() => expect(onActivated).toHaveBeenCalledTimes(1));
  });

  it("shows 'Clé invalide' on invalid status", async () => {
    mockBridge(() => Promise.resolve({ valid: false, status: "invalid", offlineGrace: false, updatesAllowed: false, tier: "standard" }));
    render(<ActivateLicense onActivated={vi.fn()} />);
    await submitKey("lic_bad");
    expect((await screen.findByRole("alert")).textContent).toContain("Clé invalide");
  });

  it("shows a clear message when the seat is already in use", async () => {
    mockBridge(() => Promise.resolve({ valid: false, status: "seat_in_use", offlineGrace: false, updatesAllowed: false, tier: "standard" }));
    render(<ActivateLicense onActivated={vi.fn()} />);
    await submitKey("lic_used");
    const msg = (await screen.findByRole("alert")).textContent ?? "";
    expect(msg).toContain("déjà lié à un autre appareil");
    // Le message doit GUIDER vers la libération du siège (pas juste constater).
    expect(msg).toContain("Libérer ce siège");
  });

  it("shows the offline message when no cache exists", async () => {
    mockBridge(() =>
      Promise.resolve({ valid: false, status: "unknown", offlineGrace: false, updatesAllowed: false, tier: "standard", error: "offline" }),
    );
    render(<ActivateLicense onActivated={vi.fn()} />);
    await submitKey("lic_offline");
    expect((await screen.findByRole("alert")).textContent).toContain("Hors ligne");
  });

  it("never passes the license key to console", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mockBridge(() => Promise.resolve({ valid: true, status: "active", offlineGrace: false, updatesAllowed: true, tier: "standard" }));
    const onActivated = vi.fn();
    render(<ActivateLicense onActivated={onActivated} />);
    await submitKey("lic_super_secret");
    await waitFor(() => expect(onActivated).toHaveBeenCalled());
    for (const spy of [logSpy, errorSpy, warnSpy]) {
      for (const call of spy.mock.calls) {
        expect(JSON.stringify(call)).not.toContain("lic_super_secret");
      }
    }
  });
});

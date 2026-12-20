import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";

import { LicenseGate } from "../LicenseGate";
import type { LicenseActivationResult } from "../../../praxia-bridge";

function setBridge(status: () => Promise<LicenseActivationResult>) {
  (window as unknown as { praxia?: unknown }).praxia = {
    getLicenseStatus: vi.fn(status),
    activateLicense: vi.fn(),
  };
}

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: unknown }).praxia;
  vi.restoreAllMocks();
});

describe("LicenseGate", () => {
  it("renders children when the bridge is undefined (dev/browser/test)", () => {
    delete (window as unknown as { praxia?: unknown }).praxia;
    render(
      <LicenseGate>
        <div>app-content</div>
      </LicenseGate>,
    );
    expect(screen.getByText("app-content")).toBeTruthy();
  });

  it("renders children when the license status is valid", async () => {
    setBridge(() => Promise.resolve({ valid: true, status: "active", offlineGrace: false, updatesAllowed: true, tier: "standard" }));
    render(
      <LicenseGate>
        <div>app-content</div>
      </LicenseGate>,
    );
    await waitFor(() => expect(screen.getByText("app-content")).toBeTruthy());
  });

  it("keeps access but shows a banner when the subscription lapsed (valid, no updates)", async () => {
    setBridge(() =>
      Promise.resolve({ valid: true, status: "canceled", offlineGrace: false, updatesAllowed: false, tier: "standard" }),
    );
    render(
      <LicenseGate>
        <div>app-content</div>
      </LicenseGate>,
    );
    await waitFor(() => expect(screen.getByText("app-content")).toBeTruthy());
    expect(screen.getByText(/mises à jour.*désactivées/i)).toBeTruthy();
  });

  it("renders ActivateLicense when the license is not valid", async () => {
    setBridge(() => Promise.resolve({ valid: false, status: "unknown", offlineGrace: false, updatesAllowed: false, tier: "standard" }));
    render(
      <LicenseGate>
        <div>app-content</div>
      </LicenseGate>,
    );
    await waitFor(() => expect(screen.getByText("Activer Praxia")).toBeTruthy());
    expect(screen.queryByText("app-content")).toBeNull();
  });

  it("returns to ActivateLicense when onLicenseInvalidated fires", async () => {
    let listener: (() => void) | undefined;
    const getLicenseStatus = vi
      .fn()
      .mockResolvedValueOnce({
        valid: true,
        status: "active",
        offlineGrace: false,
        updatesAllowed: true,
        tier: "standard",
      })
      .mockResolvedValueOnce({
        valid: false,
        status: "revoked",
        offlineGrace: false,
        updatesAllowed: false,
        tier: "standard",
      });
    (window as unknown as { praxia?: unknown }).praxia = {
      getLicenseStatus,
      activateLicense: vi.fn(),
      onLicenseInvalidated: (callback: () => void) => {
        listener = callback;
        return () => {
          listener = undefined;
        };
      },
    };
    render(
      <LicenseGate>
        <div>app-content</div>
      </LicenseGate>,
    );
    await waitFor(() => expect(screen.getByText("app-content")).toBeTruthy());
    listener?.();
    await waitFor(() => expect(screen.getByText("Activer Praxia")).toBeTruthy());
    expect(screen.queryByText("app-content")).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { NotifsSection } from "../NotifsSection";
import type { PraxiaBridge } from "../../../praxia-bridge.d";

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

describe("NotifsSection", () => {
  it("falls back to the empty state without the native bridge", () => {
    render(<NotifsSection />);
    expect(screen.getByText(/Aucun réglage de notification/)).not.toBeNull();
  });

  it("reflects and persists the notification preference", async () => {
    const setPref = vi.fn().mockResolvedValue({ notifyOnLibraryUpdate: false });
    setBridge({
      getNotifyPreference: vi.fn().mockResolvedValue({ notifyOnLibraryUpdate: true }),
      setNotifyPreference: setPref,
    });

    render(<NotifsSection />);
    const toggle = await screen.findByRole("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(toggle);
    expect(setPref).toHaveBeenCalledWith(false);
    await waitFor(() => expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false"));
  });
});

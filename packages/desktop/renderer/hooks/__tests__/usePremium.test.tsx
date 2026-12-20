import { describe, it, expect, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { PraxiaBridge } from "../../praxia-bridge.d";
import { usePremium } from "../usePremium";

afterEach(() => { delete (window as { praxia?: PraxiaBridge }).praxia; });

describe("usePremium", () => {
  it("is false without the native bridge (dev browser)", async () => {
    const { result } = renderHook(() => usePremium());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.premium).toBe(false);
  });

  it("is true when the license tier is premium", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve({ valid: true, status: "active", offlineGrace: false, updatesAllowed: true, tier: "premium" }),
    };
    const { result } = renderHook(() => usePremium());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.premium).toBe(true);
  });

  it("is false when tier is standard", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve({ valid: true, status: "active", offlineGrace: false, updatesAllowed: true, tier: "standard" }),
    };
    const { result } = renderHook(() => usePremium());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.premium).toBe(false);
  });
});

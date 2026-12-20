import { afterEach, describe, expect, it, vi } from "vitest";

import { scheduleLicenseRevalidate } from "../electron/license-revalidate-schedule";

const KEY = "lic_secret_payload.signature";

function context() {
  return {
    baseUrl: "https://portal.test",
    licenseKey: KEY,
    deviceId: "device-mac-1",
    dir: "/tmp/praxia-license-test",
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("scheduleLicenseRevalidate", () => {
  it("skips the tick when no licence is activated", async () => {
    vi.useFakeTimers();
    const revalidate = vi.fn(async () => ({ ok: true as const }));
    const { dispose } = scheduleLicenseRevalidate({
      bootDelayMs: 40_000,
      intervalMs: 6 * 60 * 60 * 1000,
      getContext: () => null,
      onInvalidated: vi.fn(),
      refreshCache: vi.fn(),
      clearCache: vi.fn(),
      revalidate,
    });
    await vi.advanceTimersByTimeAsync(40_000);
    expect(revalidate).not.toHaveBeenCalled();
    dispose();
  });

  it("runs at boot delay then every interval (same 6 h rhythm as auto-update)", async () => {
    vi.useFakeTimers();
    const revalidate = vi.fn(async () => ({ ok: true as const }));
    const refreshCache = vi.fn(() => true);
    const { dispose } = scheduleLicenseRevalidate({
      bootDelayMs: 40_000,
      intervalMs: 6 * 60 * 60 * 1000,
      now: () => 1_700_000_000_000,
      getContext: context,
      onInvalidated: vi.fn(),
      refreshCache,
      clearCache: vi.fn(),
      revalidate,
    });
    await vi.advanceTimersByTimeAsync(39_999);
    expect(revalidate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(revalidate).toHaveBeenCalledTimes(1);
    expect(refreshCache).toHaveBeenCalledWith("/tmp/praxia-license-test", 1_700_000_000_000);
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
    expect(revalidate).toHaveBeenCalledTimes(2);
    dispose();
  });

  it("network → no-op (grace stays, cache untouched)", async () => {
    vi.useFakeTimers();
    const refreshCache = vi.fn();
    const clearCache = vi.fn();
    const onInvalidated = vi.fn();
    const { dispose } = scheduleLicenseRevalidate({
      bootDelayMs: 0,
      intervalMs: 60_000,
      getContext: context,
      onInvalidated,
      refreshCache,
      clearCache,
      revalidate: async () => ({ ok: false, error: "network" }),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(refreshCache).not.toHaveBeenCalled();
    expect(clearCache).not.toHaveBeenCalled();
    expect(onInvalidated).not.toHaveBeenCalled();
    dispose();
  });

  it("revoked / seat_in_use → clear cache + onInvalidated (no key in the callback)", async () => {
    vi.useFakeTimers();
    for (const error of ["revoked", "seat_in_use"] as const) {
      const clearCache = vi.fn();
      const onInvalidated = vi.fn();
      const { dispose } = scheduleLicenseRevalidate({
        bootDelayMs: 0,
        intervalMs: 60_000,
        getContext: context,
        onInvalidated,
        refreshCache: vi.fn(),
        clearCache,
        revalidate: async () => ({ ok: false, error }),
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(clearCache).toHaveBeenCalledWith("/tmp/praxia-license-test");
      expect(onInvalidated).toHaveBeenCalledWith(error);
      expect(onInvalidated.mock.calls[0]?.[0]).not.toContain("lic_");
      dispose();
    }
  });

  it("dispose stops further ticks", async () => {
    vi.useFakeTimers();
    const revalidate = vi.fn(async () => ({ ok: true as const }));
    const { dispose } = scheduleLicenseRevalidate({
      bootDelayMs: 10_000,
      intervalMs: 20_000,
      getContext: context,
      onInvalidated: vi.fn(),
      refreshCache: vi.fn(),
      clearCache: vi.fn(),
      revalidate,
    });
    dispose();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(revalidate).not.toHaveBeenCalled();
  });

  it("tick réentrant ignoré tant que le précédent tourne", async () => {
    vi.useFakeTimers();
    let release: (r: { ok: true }) => void = () => {};
    const revalidate = vi.fn(
      () =>
        new Promise<{ ok: true }>((resolve) => {
          release = resolve;
        }),
    );
    const { dispose } = scheduleLicenseRevalidate({
      bootDelayMs: 1_000,
      intervalMs: 5_000,
      getContext: context,
      onInvalidated: vi.fn(),
      refreshCache: vi.fn(() => true),
      clearCache: vi.fn(),
      revalidate: revalidate as never,
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(revalidate).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(revalidate).toHaveBeenCalledTimes(1);
    release({ ok: true });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(revalidate).toHaveBeenCalledTimes(2);
    release({ ok: true });
    dispose();
  });
});

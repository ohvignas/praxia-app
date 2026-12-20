import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { useLegalLibraryStatus } from "../useLegalLibraryStatus";

afterEach(() => {
  vi.restoreAllMocks();
});

const STATUS_RESPONSE = {
  packs: [
    {
      jurisdiction_id: "FR",
      installed: true as const,
      stale: false,
      freshness: {
        status: "fresh",
        sourceId: "legifrance-codes",
        checkedAt: "2026-05-20T04:12:00Z",
        ageHours: 2,
        maxAgeHours: 36,
        reason: "source snapshot is inside daily freshness window",
      },
    },
  ],
};

describe("useLegalLibraryStatus", () => {
  it("returns loading=true, packs=null, lastSyncedAt=null on first render", () => {
    vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useLegalLibraryStatus());
    expect(result.current.loading).toBe(true);
    expect(result.current.packs).toBeNull();
    expect(result.current.lastSyncedAt).toBeNull();
    expect(result.current.fallbackToFixture).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("resolves packs and lastSyncedAt when fetch succeeds", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(STATUS_RESPONSE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const { result } = renderHook(() => useLegalLibraryStatus());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.packs).not.toBeNull();
    expect(result.current.packs!.length).toBe(1);
    expect(result.current.lastSyncedAt).toBe("2026-05-20T04:12:00Z");
    expect(result.current.fallbackToFixture).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("sets packs=null, fallbackToFixture=true, error set when fetch fails", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));

    const { result } = renderHook(() => useLegalLibraryStatus());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.packs).toBeNull();
    expect(result.current.fallbackToFixture).toBe(true);
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.lastSyncedAt).toBeNull();
  });

  it("caseLawPending=true when a pack has pendingTiers=['case_law']", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          packs: [
            {
              jurisdiction_id: "FR",
              installed: true,
              stale: false,
              freshness: { status: "fresh", sourceId: "legi", checkedAt: "2026-05-20T04:12:00Z", ageHours: 2, maxAgeHours: 36, reason: "ok" },
              pendingTiers: ["case_law"],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const { result } = renderHook(() => useLegalLibraryStatus());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.caseLawPending).toBe(true);
  });

  it("caseLawPending=false when no pendingTiers", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(STATUS_RESPONSE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const { result } = renderHook(() => useLegalLibraryStatus());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.caseLawPending).toBe(false);
  });

  it("refresh() re-fetches the status (used after a pack install completes)", async () => {
    // Réponse FRAÎCHE par appel : un Response ne peut lire son body qu'une fois.
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(STATUS_RESPONSE), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const { result } = renderHook(() => useLegalLibraryStatus());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(spy).toHaveBeenCalledTimes(1);

    act(() => result.current.refresh());
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(result.current.packs).not.toBeNull();
  });
});

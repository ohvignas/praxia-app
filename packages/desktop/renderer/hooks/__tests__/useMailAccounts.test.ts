import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, act, cleanup } from "@testing-library/react";
import { useMailAccounts } from "../useMailAccounts";
import * as api from "@/lib/api/mail";

describe("useMailAccounts", () => {
  // Unmount each render so its onMailChanged subscription is torn down — otherwise
  // leaked listeners from prior tests refetch on emit and inflate the call count.
  afterEach(() => cleanup());

  it("charge les comptes", async () => {
    vi.spyOn(api, "listMailAccounts").mockResolvedValue({ data: [{ id: "a1", provider: "imap", email: "h@b.fr", display_name: null, status: "connected" }] });
    const { result } = renderHook(() => useMailAccounts());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toHaveLength(1);
    expect(result.current.error).toBeNull();
  });
  it("expose error si backend injoignable, sans mock", async () => {
    vi.spyOn(api, "listMailAccounts").mockRejectedValue(new Error("down"));
    const { result } = renderHook(() => useMailAccounts());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual([]);
    expect(result.current.error).toBeInstanceOf(Error);
  });
  it("se rafraîchit quand mailChanged est émis", async () => {
    const { emitMailChanged } = await import("@/lib/mail/mail-events");
    const spy = vi.spyOn(api, "listMailAccounts").mockResolvedValue({ data: [] });
    const { result } = renderHook(() => useMailAccounts());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(spy).toHaveBeenCalledTimes(1);
    await act(async () => { emitMailChanged(); });
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
  });
});

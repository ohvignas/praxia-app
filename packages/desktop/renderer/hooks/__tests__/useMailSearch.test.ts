import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useMailSearch } from "../useMailSearch";
import * as api from "@/lib/api/mail";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("useMailSearch", () => {
  it("debounce 300ms puis appelle l'API avec la requête et les filtres", async () => {
    const spy = vi.spyOn(api, "searchMailThreads").mockResolvedValue({ data: [] });
    const { rerender } = renderHook(({ q }) => useMailSearch({ q, accountId: "a1", unread: true }), { initialProps: { q: "qual" } });
    rerender({ q: "qualiopi" });
    expect(spy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith({ q: "qualiopi", accountId: "a1", unread: true });
  });

  it("requête vide → pas d'appel, résultats null (mode liste normale)", async () => {
    const spy = vi.spyOn(api, "searchMailThreads").mockResolvedValue({ data: [] });
    const { result } = renderHook(() => useMailSearch({ q: "" }));
    await vi.advanceTimersByTimeAsync(400);
    expect(spy).not.toHaveBeenCalled();
    expect(result.current.results).toBeNull();
  });
});

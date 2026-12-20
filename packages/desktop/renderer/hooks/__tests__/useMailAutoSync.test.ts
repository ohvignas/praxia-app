import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useMailAutoSync } from "../useMailAutoSync";
import * as api from "@/lib/api/mail";
import * as events from "@/lib/mail/mail-events";

const acc = (id: string, status = "connected") => ({ id, provider: "imap", email: id + "@b.fr", display_name: null, status });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("useMailAutoSync", () => {
  it("sync immédiate au montage, sans attendre l'intervalle", async () => {
    vi.spyOn(api, "listMailAccounts").mockResolvedValue({ data: [acc("a")] });
    const sync = vi.spyOn(api, "syncAccount").mockResolvedValue({ ok: true });
    renderHook(() => useMailAutoSync(60_000));
    await vi.advanceTimersByTimeAsync(0);
    expect(sync).toHaveBeenCalledWith("a");
  });

  it("au tick : sync chaque compte connecté puis émet mailChanged", async () => {
    vi.spyOn(api, "listMailAccounts").mockResolvedValue({ data: [acc("a"), acc("b")] });
    const sync = vi.spyOn(api, "syncAccount").mockResolvedValue({ ok: true });
    const emit = vi.spyOn(events, "emitMailChanged");
    renderHook(() => useMailAutoSync(1000));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync).toHaveBeenCalledWith("a");
    expect(sync).toHaveBeenCalledWith("b");
    expect(emit).toHaveBeenCalled();
  });

  it("ne sync PAS les comptes en needs_reauth", async () => {
    vi.spyOn(api, "listMailAccounts").mockResolvedValue({ data: [acc("a", "needs_reauth")] });
    const sync = vi.spyOn(api, "syncAccount").mockResolvedValue({ ok: true });
    renderHook(() => useMailAutoSync(1000));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync).not.toHaveBeenCalled();
  });

  it("pas de chevauchement : un tick lent n'est pas doublé", async () => {
    vi.spyOn(api, "listMailAccounts").mockResolvedValue({ data: [acc("a")] });
    let resolve!: () => void;
    const sync = vi.spyOn(api, "syncAccount").mockImplementation(() => new Promise((r) => { resolve = () => r({ ok: true }); }));
    renderHook(() => useMailAutoSync(1000));
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync).toHaveBeenCalledTimes(1);
    resolve();
  });
});

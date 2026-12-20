import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, waitFor, cleanup } from "@testing-library/react";
import { useNotifications } from "../useNotifications";
import * as api from "@/lib/api/notifications";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const N = (id: string, read = false) => ({ id, type: "agent_result", severity: "info", title: `T${id}`, body: "", action_url: null, read_at: read ? "2026-06-13T00:00:00.000Z" : null, created_at: "2026-06-13T10:00:00.000Z" });

describe("useNotifications", () => {
  it("loads items + unread on mount", async () => {
    vi.spyOn(api, "listNotifications").mockResolvedValue({ data: [N("a"), N("b", true)], unread: 1 });
    const { result } = renderHook(() => useNotifications());
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.unread).toBe(1);
  });

  it("markRead optimistically decrements unread", async () => {
    vi.spyOn(api, "listNotifications").mockResolvedValue({ data: [N("a")], unread: 1 });
    vi.spyOn(api, "markNotificationRead").mockResolvedValue({ read: true });
    const { result } = renderHook(() => useNotifications());
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    await act(async () => { await result.current.markRead("a"); });
    expect(result.current.unread).toBe(0);
    expect(result.current.items[0]?.read_at).not.toBeNull();
  });

  it("does NOT fire a native toast for the initial backlog", async () => {
    const notifyNative = vi.fn().mockResolvedValue({ ok: true });
    (globalThis as unknown as { praxia?: unknown }).praxia = { notifyNative };
    vi.spyOn(api, "listNotifications").mockResolvedValue({ data: [N("a")], unread: 1 });
    renderHook(() => useNotifications());
    await waitFor(() => expect(api.listNotifications).toHaveBeenCalled());
    expect(notifyNative).not.toHaveBeenCalled();
    delete (globalThis as unknown as { praxia?: unknown }).praxia;
  });

  it("fires a native toast for a newly-arrived unread item on a later poll", async () => {
    const notifyNative = vi.fn().mockResolvedValue({ ok: true });
    (globalThis as unknown as { praxia?: unknown }).praxia = { notifyNative };
    const spy = vi.spyOn(api, "listNotifications")
      .mockResolvedValueOnce({ data: [N("a")], unread: 1 })
      .mockResolvedValue({ data: [N("b"), N("a")], unread: 2 });
    const { result } = renderHook(() => useNotifications());
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    await act(async () => { await result.current.reload(); });
    await waitFor(() => expect(notifyNative).toHaveBeenCalledWith({ title: "Tb", body: "" }));
    spy.mockRestore();
    delete (globalThis as unknown as { praxia?: unknown }).praxia;
  });
});

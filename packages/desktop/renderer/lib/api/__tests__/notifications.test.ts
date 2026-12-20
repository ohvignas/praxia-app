import { describe, it, expect, vi, afterEach } from "vitest";
import { listNotifications, markNotificationRead, markAllNotificationsRead } from "../notifications";

afterEach(() => vi.restoreAllMocks());

describe("notifications api client", () => {
  it("GET /v1/notifications returns data + unread", async () => {
    const body = { data: [{ id: "a", type: "agent_result", severity: "info", title: "T", body: "", action_url: null, read_at: null, created_at: "2026-06-13T10:00:00.000Z" }], unread: 1 };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
    const res = await listNotifications();
    expect(res.unread).toBe(1);
    expect(res.data[0]?.id).toBe("a");
  });

  it("POST /v1/notifications/:id/read uses POST", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ read: true }), { status: 200 }));
    await markNotificationRead("a");
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("/v1/notifications/a/read"), expect.objectContaining({ method: "POST" }));
  });

  it("POST /v1/notifications/read-all uses POST", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ read: 2 }), { status: 200 }));
    await markAllNotificationsRead();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("/v1/notifications/read-all"), expect.objectContaining({ method: "POST" }));
  });
});

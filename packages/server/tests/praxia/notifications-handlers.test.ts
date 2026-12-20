import { describe, it, expect, beforeEach } from "vitest";
import { makePraxiaCtx } from "./_fixtures.js";
import {
  handleListNotifications,
  handleMarkNotificationRead,
  handleMarkAllNotificationsRead,
  handleReportLegalPackUpdate,
} from "../../src/api/v1/praxia/notifications/handlers.js";

describe("notification handlers", () => {
  let ctx: ReturnType<typeof makePraxiaCtx>;
  beforeEach(() => { ctx = makePraxiaCtx(); });

  it("refuse sans bearer valide", async () => {
    const r = await handleListNotifications("bad-token", ctx);
    expect(r.ok).toBe(false);
  });

  it("liste vide au départ avec unread=0", async () => {
    const r = (await handleListNotifications("valid-token", ctx)) as { ok: true; body: { data: unknown[]; unread: number } };
    expect(r.ok).toBe(true);
    expect(r.body.data).toHaveLength(0);
    expect(r.body.unread).toBe(0);
  });

  it("renvoie les notifications créées, plus récentes en premier, et le compteur unread", async () => {
    ctx.notifications.create({ cabinet_id: "cab-1", type: "agent_result", title: "Run A", id: "a1", created_at: "2026-06-13T10:00:00.000Z" });
    ctx.notifications.create({ cabinet_id: "cab-1", type: "sync_error", severity: "warning", title: "Sync KO", id: "b1", created_at: "2026-06-13T11:00:00.000Z" });
    const r = (await handleListNotifications("valid-token", ctx)) as { ok: true; body: { data: Array<{ id: string }>; unread: number } };
    expect(r.body.data.map((n) => n.id)).toEqual(["b1", "a1"]);
    expect(r.body.unread).toBe(2);
  });

  it("marque une notification comme lue", async () => {
    ctx.notifications.create({ cabinet_id: "cab-1", type: "agent_result", title: "Run A", id: "a1" });
    const r = (await handleMarkNotificationRead("a1", "valid-token", ctx)) as { ok: true; body: { read: boolean } };
    expect(r.ok).toBe(true);
    expect(ctx.notifications.unreadCount({ cabinet_id: "cab-1" })).toBe(0);
  });

  it("404 si la notification n'existe pas", async () => {
    const r = await handleMarkNotificationRead("00000000-0000-0000-0000-000000000000", "valid-token", ctx);
    expect(r.ok).toBe(false);
  });

  it("marque tout comme lu", async () => {
    ctx.notifications.create({ cabinet_id: "cab-1", type: "agent_result", title: "A", id: "a1" });
    ctx.notifications.create({ cabinet_id: "cab-1", type: "agent_result", title: "B", id: "b1" });
    const r = (await handleMarkAllNotificationsRead("valid-token", ctx)) as { ok: true; body: { read: number } };
    expect(r.body.read).toBe(2);
    expect(ctx.notifications.unreadCount({ cabinet_id: "cab-1" })).toBe(0);
  });

  it("MAJ pack juridique : crée une notif system (#/library), dédupliquée par version", async () => {
    const a = (await handleReportLegalPackUpdate({ targetVersion: "2026.06.13" }, "valid-token", ctx)) as { ok: true; body: { created: boolean } };
    expect(a.ok).toBe(true);
    expect(a.body.created).toBe(true);
    const list = ctx.notifications.list({ cabinet_id: "cab-1" });
    expect(list[0]?.type).toBe("system");
    expect(list[0]?.action_url).toBe("#/library");
    // même version → dédupliquée
    const b = (await handleReportLegalPackUpdate({ targetVersion: "2026.06.13" }, "valid-token", ctx)) as { ok: true; body: { created: boolean } };
    expect(b.body.created).toBe(false);
    expect(ctx.notifications.list({ cabinet_id: "cab-1" })).toHaveLength(1);
  });

  it("MAJ pack juridique : refuse un body invalide", async () => {
    const r = await handleReportLegalPackUpdate({}, "valid-token", ctx);
    expect(r.ok).toBe(false);
  });

  it("MAJ pack juridique : refuse sans bearer valide", async () => {
    const r = await handleReportLegalPackUpdate({ targetVersion: "x" }, "bad-token", ctx);
    expect(r.ok).toBe(false);
  });
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { NotificationStore } from "../../src/persistence/notification-store.js";

let dataDir: string;
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "praxia-notifstore-")); });
afterEach(() => { rmSync(dataDir, { recursive: true, force: true }); });

function openDb() {
  const db = openPraxiaDb({ path: join(dataDir, "praxia.db"), key: randomBytes(32) });
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1','C1',0,'2026-01-01')").run();
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-2','C2',0,'2026-01-01')").run();
  return db;
}

describe("NotificationStore", () => {
  it("creates, lists newest-first, and counts unread, scoped by cabinet", () => {
    const db = openDb();
    const store = new NotificationStore(db);
    store.create({ cabinet_id: "cab-1", type: "agent_result", title: "Run terminé", body: "ok", id: "a", created_at: "2026-06-13T10:00:00.000Z" });
    store.create({ cabinet_id: "cab-1", type: "sync_error", severity: "warning", title: "Sync échouée", id: "b", created_at: "2026-06-13T11:00:00.000Z" });
    store.create({ cabinet_id: "cab-2", type: "agent_result", title: "Autre cabinet", id: "c", created_at: "2026-06-13T12:00:00.000Z" });

    const list = store.list({ cabinet_id: "cab-1" });
    expect(list.map((n) => n.id)).toEqual(["b", "a"]);
    expect(store.unreadCount({ cabinet_id: "cab-1" })).toBe(2);
    db.close();
  });

  it("dedupes by dedup_key (INSERT OR IGNORE) but allows NULL dedup_key collisions", () => {
    const db = openDb();
    const store = new NotificationStore(db);
    const first = store.create({ cabinet_id: "cab-1", type: "echeance", title: "X", dedup_key: "echeance:d1" });
    const second = store.create({ cabinet_id: "cab-1", type: "echeance", title: "X again", dedup_key: "echeance:d1" });
    expect(first).not.toBeNull();
    expect(second).toBeNull();
    store.create({ cabinet_id: "cab-1", type: "agent_result", title: "e1", dedup_key: null });
    store.create({ cabinet_id: "cab-1", type: "agent_result", title: "e2", dedup_key: null });
    expect(store.list({ cabinet_id: "cab-1" })).toHaveLength(3);
    db.close();
  });

  it("marks one and all as read", () => {
    const db = openDb();
    const store = new NotificationStore(db);
    store.create({ cabinet_id: "cab-1", type: "agent_result", title: "A", id: "a" });
    store.create({ cabinet_id: "cab-1", type: "agent_result", title: "B", id: "b" });
    expect(store.markRead({ id: "a", cabinet_id: "cab-1" })).toBe(true);
    expect(store.unreadCount({ cabinet_id: "cab-1" })).toBe(1);
    expect(store.markRead({ id: "a", cabinet_id: "cab-1" })).toBe(false);
    const n = store.markAllRead({ cabinet_id: "cab-1" });
    expect(n).toBe(1);
    expect(store.unreadCount({ cabinet_id: "cab-1" })).toBe(0);
    db.close();
  });

  it("generates echeance notifications from case_deadline within the horizon, idempotently", () => {
    const db = openDb();
    db.prepare("INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES ('case-a','cab-1','R','N','M','medium',1,0,'2026-01-01')").run();
    db.prepare("INSERT INTO case_deadline (id, cabinet_id, case_id, label, due_date, is_seed, created_at) VALUES ('d-soon','cab-1','case-a','Audience','2026-06-14',0,'2026-06-01')").run();
    db.prepare("INSERT INTO case_deadline (id, cabinet_id, case_id, label, due_date, is_seed, created_at) VALUES ('d-far','cab-1','case-a','Plaidoirie','2026-07-13',0,'2026-06-01')").run();
    const store = new NotificationStore(db);
    const created = store.generateDeadlineNotifications({ cabinet_id: "cab-1", withinDays: 7, today: "2026-06-13" });
    expect(created).toBe(1);
    const again = store.generateDeadlineNotifications({ cabinet_id: "cab-1", withinDays: 7, today: "2026-06-13" });
    expect(again).toBe(0);
    const list = store.list({ cabinet_id: "cab-1" });
    expect(list).toHaveLength(1);
    expect(list[0]?.type).toBe("echeance");
    expect(list[0]?.severity).toBe("warning");
    expect(list[0]?.action_url).toBe("#/cases/case-a");
    db.close();
  });
});

describe("NotificationStore.generateDeadlineNotifications", () => {
  function addDeadline(db: ReturnType<typeof openDb>, id: string, due: string, doneAt: string | null) {
    db.prepare(
      "INSERT INTO case_deadline (id, cabinet_id, case_id, label, due_date, created_at, done_at) VALUES (?, 'cab-1', 'c1', ?, ?, '2026-01-01', ?)",
    ).run(id, `Échéance ${id}`, due, doneAt);
  }

  it("ignore les échéances faites", () => {
    const db = openDb();
    addDeadline(db, "open1", "2026-11-16", null);
    addDeadline(db, "done1", "2026-11-16", "2026-11-14T10:00:00.000Z");
    const store = new NotificationStore(db);
    expect(store.generateDeadlineNotifications({ cabinet_id: "cab-1", today: "2026-11-14" })).toBe(1);
    const items = store.list({ cabinet_id: "cab-1" });
    expect(items.map((n) => n.related_entity_id)).toEqual(["open1"]);
    db.close();
  });

  it("sans `today`, utilise le jour LOCAL du serveur (pas le jour UTC)", () => {
    const db = openDb();
    addDeadline(db, "past", "2026-11-13", null);
    const store = new NotificationStore(db);
    const previousTz = process.env.TZ;
    process.env.TZ = "Pacific/Auckland"; // UTC+13 : discrimine aussi en CI (UTC)
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      // 00 h 30 locale le 14 : en UTC il est encore le 13, la veille serait comptée « à venir ».
      vi.setSystemTime(new Date(2026, 10, 14, 0, 30));
      expect(store.generateDeadlineNotifications({ cabinet_id: "cab-1" })).toBe(0);
    } finally {
      vi.useRealTimers();
      if (previousTz === undefined) delete process.env.TZ;
      else process.env.TZ = previousTz;
    }
    db.close();
  });
});

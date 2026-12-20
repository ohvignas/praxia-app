import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export type NotificationType = "echeance" | "agent_result" | "sync_error" | "system" | "security_alert";
export type NotificationSeverity = "info" | "warning" | "critical";

export interface Notification {
  id: string;
  cabinet_id: string;
  type: NotificationType;
  severity: NotificationSeverity;
  title: string;
  body: string;
  related_entity_type: string | null;
  related_entity_id: string | null;
  action_url: string | null;
  dedup_key: string | null;
  read_at: string | null;
  created_at: string;
}

export interface CreateNotificationInput {
  cabinet_id: string;
  type: NotificationType;
  title: string;
  severity?: NotificationSeverity;
  body?: string;
  related_entity_type?: string | null;
  related_entity_id?: string | null;
  action_url?: string | null;
  dedup_key?: string | null;
  id?: string;
  created_at?: string;
}

const COLUMNS =
  "id, cabinet_id, type, severity, title, body, related_entity_type, related_entity_id, action_url, dedup_key, read_at, created_at";

/** Jour calendrier LOCAL `YYYY-MM-DD` (jamais `toISOString()`, qui est en UTC). */
function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export class NotificationStore {
  constructor(private readonly db: DatabaseType) {}

  /** Inserts a notification. Returns the row, or null when deduped (dedup_key already present for this cabinet). */
  create(input: CreateNotificationInput): Notification | null {
    const id = input.id ?? randomUUID();
    const created_at = input.created_at ?? new Date().toISOString();
    const severity = input.severity ?? "info";
    const body = input.body ?? "";
    const related_entity_type = input.related_entity_type ?? null;
    const related_entity_id = input.related_entity_id ?? null;
    const action_url = input.action_url ?? null;
    const dedup_key = input.dedup_key ?? null;
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO notification (${COLUMNS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id, input.cabinet_id, input.type, severity, input.title, body,
        related_entity_type, related_entity_id, action_url, dedup_key, null, created_at,
      );
    if (res.changes === 0) return null;
    return {
      id, cabinet_id: input.cabinet_id, type: input.type, severity, title: input.title, body,
      related_entity_type, related_entity_id, action_url, dedup_key, read_at: null, created_at,
    };
  }

  list(args: { cabinet_id: string; limit?: number }): Notification[] {
    return this.db
      .prepare(
        `SELECT ${COLUMNS} FROM notification WHERE cabinet_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`,
      )
      .all(args.cabinet_id, args.limit ?? 50) as Notification[];
  }

  unreadCount(args: { cabinet_id: string }): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS n FROM notification WHERE cabinet_id = ? AND read_at IS NULL")
      .get(args.cabinet_id) as { n: number };
    return row.n;
  }

  markRead(args: { id: string; cabinet_id: string }): boolean {
    const res = this.db
      .prepare("UPDATE notification SET read_at = ? WHERE id = ? AND cabinet_id = ? AND read_at IS NULL")
      .run(new Date().toISOString(), args.id, args.cabinet_id);
    return res.changes > 0;
  }

  markAllRead(args: { cabinet_id: string }): number {
    const res = this.db
      .prepare("UPDATE notification SET read_at = ? WHERE cabinet_id = ? AND read_at IS NULL")
      .run(new Date().toISOString(), args.cabinet_id);
    return res.changes;
  }

  /**
   * Lazily turns `case_deadline` rows due within `withinDays` into `echeance`
   * notifications. Idempotent via dedup_key `echeance:<deadline_id>`. Returns how
   * many NEW notifications were created. Done deadlines (`done_at`) are skipped.
   * `today` ("YYYY-MM-DD", LOCAL day) defaults to the server's local day, injectable for tests.
   */
  generateDeadlineNotifications(args: { cabinet_id: string; withinDays?: number; today?: string }): number {
    const within = args.withinDays ?? 7;
    const today = args.today ?? localDay(new Date());
    const horizon = new Date(`${today}T00:00:00.000Z`);
    horizon.setUTCDate(horizon.getUTCDate() + within);
    const horizonStr = horizon.toISOString().slice(0, 10);
    const rows = this.db
      .prepare(
        "SELECT id, case_id, label, due_date FROM case_deadline WHERE cabinet_id = ? AND done_at IS NULL AND due_date >= ? AND due_date <= ?",
      )
      .all(args.cabinet_id, today, horizonStr) as Array<{ id: string; case_id: string; label: string; due_date: string }>;
    let created = 0;
    const todayMs = new Date(`${today}T00:00:00.000Z`).getTime();
    for (const d of rows) {
      const daysLeft = Math.round((new Date(`${d.due_date}T00:00:00.000Z`).getTime() - todayMs) / 86400000);
      const made = this.create({
        cabinet_id: args.cabinet_id,
        type: "echeance",
        severity: daysLeft <= 2 ? "warning" : "info",
        title: d.label,
        body: `Échéance le ${d.due_date}`,
        related_entity_type: "deadline",
        related_entity_id: d.id,
        action_url: `#/cases/${d.case_id}`,
        dedup_key: `echeance:${d.id}`,
      });
      if (made) created++;
    }
    return created;
  }
}

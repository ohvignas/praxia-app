import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export interface TimeEntry {
  id: string;
  cabinet_id: string;
  case_id: string;
  /** Jour travaillé `YYYY-MM-DD`. */
  work_date: string;
  /** Durée en minutes, de 1 à 1440. */
  minutes: number;
  description: string;
  billable: boolean;
  created_at: string;
}

interface TimeEntryRow extends Omit<TimeEntry, "billable"> {
  billable: number;
}

const COLUMNS = "id, cabinet_id, case_id, work_date, minutes, description, billable, created_at";

const toEntry = (row: TimeEntryRow): TimeEntry => ({ ...row, billable: row.billable === 1 });

export class SqlCipherTimeEntryStore {
  constructor(private readonly db: DatabaseType) {}

  /** Jour le plus récent d'abord, puis la saisie la plus récente. */
  list(args: { cabinet_id: string; case_id: string }): TimeEntry[] {
    const rows = this.db
      .prepare(
        `SELECT ${COLUMNS} FROM time_entry WHERE cabinet_id = ? AND case_id = ?
          ORDER BY work_date DESC, created_at DESC, id DESC`,
      )
      .all(args.cabinet_id, args.case_id) as TimeEntryRow[];
    return rows.map(toEntry);
  }

  create(input: {
    cabinet_id: string;
    case_id: string;
    work_date: string;
    minutes: number;
    description: string;
    billable: boolean;
  }): TimeEntry {
    const entry: TimeEntry = { id: randomUUID(), ...input, created_at: new Date().toISOString() };
    this.db
      .prepare(`INSERT INTO time_entry (${COLUMNS}) VALUES (?,?,?,?,?,?,?,?)`)
      .run(
        entry.id, entry.cabinet_id, entry.case_id, entry.work_date, entry.minutes,
        entry.description, entry.billable ? 1 : 0, entry.created_at,
      );
    return entry;
  }

  delete(args: { id: string; cabinet_id: string; case_id: string }): boolean {
    const res = this.db
      .prepare("DELETE FROM time_entry WHERE id = ? AND cabinet_id = ? AND case_id = ?")
      .run(args.id, args.cabinet_id, args.case_id);
    return res.changes > 0;
  }
}

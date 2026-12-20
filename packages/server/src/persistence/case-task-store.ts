import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export interface CaseTask {
  id: string;
  cabinet_id: string;
  case_id: string;
  title: string;
  done: boolean;
  created_at: string;
}

interface CaseTaskRow {
  id: string;
  cabinet_id: string;
  case_id: string;
  title: string;
  done: number;
  created_at: string;
}

function toTask(row: CaseTaskRow): CaseTask {
  return { ...row, done: row.done === 1 };
}

export class SqlCipherTaskStore {
  constructor(private readonly db: DatabaseType) {}

  list(args: { cabinet_id: string; case_id: string }): CaseTask[] {
    const rows = this.db
      .prepare(
        "SELECT id, cabinet_id, case_id, title, done, created_at FROM case_task WHERE cabinet_id = ? AND case_id = ? ORDER BY created_at ASC, id ASC",
      )
      .all(args.cabinet_id, args.case_id) as CaseTaskRow[];
    return rows.map(toTask);
  }

  create(input: { cabinet_id: string; case_id: string; title: string; id?: string; is_seed?: boolean }): CaseTask {
    const id = input.id ?? randomUUID();
    const created_at = new Date().toISOString();
    this.db
      .prepare(
        "INSERT INTO case_task (id, cabinet_id, case_id, title, done, is_seed, created_at) VALUES (?,?,?,?,0,?,?)",
      )
      .run(id, input.cabinet_id, input.case_id, input.title, input.is_seed ? 1 : 0, created_at);
    return { id, cabinet_id: input.cabinet_id, case_id: input.case_id, title: input.title, done: false, created_at };
  }

  setDone(args: { id: string; cabinet_id: string; case_id: string; done: boolean }): CaseTask | null {
    const res = this.db
      .prepare(
        "UPDATE case_task SET done = ? WHERE id = ? AND cabinet_id = ? AND case_id = ?",
      )
      .run(args.done ? 1 : 0, args.id, args.cabinet_id, args.case_id);
    if (res.changes === 0) return null;
    const row = this.db
      .prepare(
        "SELECT id, cabinet_id, case_id, title, done, created_at FROM case_task WHERE id = ? AND cabinet_id = ? AND case_id = ?",
      )
      .get(args.id, args.cabinet_id, args.case_id) as CaseTaskRow | undefined;
    return row ? toTask(row) : null;
  }

  delete(args: { id: string; cabinet_id: string; case_id: string }): boolean {
    const res = this.db
      .prepare(
        "DELETE FROM case_task WHERE id = ? AND cabinet_id = ? AND case_id = ?",
      )
      .run(args.id, args.cabinet_id, args.case_id);
    return res.changes > 0;
  }
}

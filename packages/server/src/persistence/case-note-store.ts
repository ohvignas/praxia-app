import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { nextIso } from "./monotonic-clock.js";

export interface CaseNote {
  id: string;
  cabinet_id: string;
  case_id: string;
  title: string;
  body: string;
  /** Jour de l'entretien `YYYY-MM-DD`, ou null si non daté. */
  met_at: string | null;
  created_at: string;
  updated_at: string;
}

const COLUMNS = "id, cabinet_id, case_id, title, body, met_at, created_at, updated_at";

export class SqlCipherCaseNoteStore {
  constructor(private readonly db: DatabaseType) {}

  /** Plus récent d'abord ; les notes sans date d'entretien viennent après les datées. */
  list(args: { cabinet_id: string; case_id: string }): CaseNote[] {
    return this.db
      .prepare(
        `SELECT ${COLUMNS} FROM case_note WHERE cabinet_id = ? AND case_id = ?
          ORDER BY (met_at IS NULL) ASC, met_at DESC, created_at DESC, id DESC`,
      )
      .all(args.cabinet_id, args.case_id) as CaseNote[];
  }

  create(input: {
    cabinet_id: string;
    case_id: string;
    title: string;
    body?: string | undefined;
    met_at?: string | null | undefined;
  }): CaseNote {
    // Horloge monotone : deux notes créées dans la même ms ont des created_at distincts, le tri reste stable.
    const now = nextIso();
    const note: CaseNote = {
      id: randomUUID(),
      cabinet_id: input.cabinet_id,
      case_id: input.case_id,
      title: input.title,
      body: input.body ?? "",
      met_at: input.met_at ?? null,
      created_at: now,
      updated_at: now,
    };
    this.db
      .prepare(`INSERT INTO case_note (${COLUMNS}) VALUES (?,?,?,?,?,?,?,?)`)
      .run(note.id, note.cabinet_id, note.case_id, note.title, note.body, note.met_at, note.created_at, note.updated_at);
    return note;
  }

  /** null si la note n'existe pas dans cette affaire de ce cabinet. `met_at: null` efface la date. */
  update(args: {
    id: string;
    cabinet_id: string;
    case_id: string;
    title?: string | undefined;
    body?: string | undefined;
    met_at?: string | null | undefined;
  }): CaseNote | null {
    const current = this.db
      .prepare(`SELECT ${COLUMNS} FROM case_note WHERE id = ? AND cabinet_id = ? AND case_id = ?`)
      .get(args.id, args.cabinet_id, args.case_id) as CaseNote | undefined;
    if (!current) return null;
    const next: CaseNote = {
      ...current,
      title: args.title ?? current.title,
      body: args.body ?? current.body,
      met_at: args.met_at === undefined ? current.met_at : args.met_at,
      updated_at: nextIso(), // même horloge que created_at : updated_at ≥ created_at
    };
    this.db
      .prepare("UPDATE case_note SET title = ?, body = ?, met_at = ?, updated_at = ? WHERE id = ? AND cabinet_id = ? AND case_id = ?")
      .run(next.title, next.body, next.met_at, next.updated_at, args.id, args.cabinet_id, args.case_id);
    return next;
  }

  delete(args: { id: string; cabinet_id: string; case_id: string }): boolean {
    const res = this.db
      .prepare("DELETE FROM case_note WHERE id = ? AND cabinet_id = ? AND case_id = ?")
      .run(args.id, args.cabinet_id, args.case_id);
    return res.changes > 0;
  }
}

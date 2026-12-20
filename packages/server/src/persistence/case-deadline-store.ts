import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export type DeadlineKind = "audience" | "echeance" | "rdv";

export interface CaseDeadline {
  id: string;
  cabinet_id: string;
  case_id: string;
  label: string;
  due_date: string;
  created_at: string;
  kind: DeadlineKind;
  source_document_id: string | null;
  source_excerpt: string | null;
  done_at: string | null;
}

/** Échéance d'agenda : enrichie de la référence, du client et de la clôture éventuelle de l'affaire. */
export interface CaseDeadlineWithCase extends CaseDeadline {
  case_reference: string;
  client_name: string;
  /** Affaire clôturée : ses délais restent affichés (prudence), avec la mention « affaire clôturée ». */
  case_closed_at: string | null;
}

const COLUMNS =
  "id, cabinet_id, case_id, label, due_date, created_at, kind, source_document_id, source_excerpt, done_at";

export class SqlCipherDeadlineStore {
  constructor(private readonly db: DatabaseType) {}

  list(args: { cabinet_id: string; case_id: string }): CaseDeadline[] {
    return this.db
      .prepare(
        `SELECT ${COLUMNS} FROM case_deadline WHERE cabinet_id = ? AND case_id = ? ORDER BY due_date ASC, id ASC`,
      )
      .all(args.cabinet_id, args.case_id) as CaseDeadline[];
  }

  /** Échéances de toutes les affaires du cabinet entre deux dates `YYYY-MM-DD` incluses. */
  listRange(args: { cabinet_id: string; from: string; to: string }): CaseDeadlineWithCase[] {
    return this.db
      .prepare(
        `SELECT d.id, d.cabinet_id, d.case_id, d.label, d.due_date, d.created_at, d.kind,
                d.source_document_id, d.source_excerpt, d.done_at,
                c.reference AS case_reference, c.client_name AS client_name, c.closed_at AS case_closed_at
           FROM case_deadline d
           JOIN case_file c ON c.id = d.case_id AND c.cabinet_id = d.cabinet_id
          WHERE d.cabinet_id = ? AND d.due_date >= ? AND d.due_date <= ?
          ORDER BY d.due_date ASC, d.id ASC`,
      )
      .all(args.cabinet_id, args.from, args.to) as CaseDeadlineWithCase[];
  }

  /**
   * Échéances NON faites de toutes les affaires du cabinet, strictement avant `before`
   * (`YYYY-MM-DD`), sans limite d'ancienneté : un délai dépassé ne doit jamais disparaître.
   */
  listOverdue(args: { cabinet_id: string; before: string }): CaseDeadlineWithCase[] {
    return this.db
      .prepare(
        `SELECT d.id, d.cabinet_id, d.case_id, d.label, d.due_date, d.created_at, d.kind,
                d.source_document_id, d.source_excerpt, d.done_at,
                c.reference AS case_reference, c.client_name AS client_name, c.closed_at AS case_closed_at
           FROM case_deadline d
           JOIN case_file c ON c.id = d.case_id AND c.cabinet_id = d.cabinet_id
          WHERE d.cabinet_id = ? AND d.done_at IS NULL AND d.due_date < ?
          ORDER BY d.due_date ASC, d.id ASC`,
      )
      .all(args.cabinet_id, args.before) as CaseDeadlineWithCase[];
  }

  private get(args: { id: string; cabinet_id: string; case_id: string }): CaseDeadline | null {
    return (
      (this.db
        .prepare(`SELECT ${COLUMNS} FROM case_deadline WHERE id = ? AND cabinet_id = ? AND case_id = ?`)
        .get(args.id, args.cabinet_id, args.case_id) as CaseDeadline | undefined) ?? null
    );
  }

  create(input: {
    cabinet_id: string;
    case_id: string;
    label: string;
    due_date: string;
    kind?: DeadlineKind | undefined;
    source_document_id?: string | null | undefined;
    source_excerpt?: string | null | undefined;
    id?: string;
    is_seed?: boolean;
  }): CaseDeadline {
    const id = input.id ?? randomUUID();
    const created_at = new Date().toISOString();
    const kind = input.kind ?? "echeance";
    const source_document_id = input.source_document_id ?? null;
    const source_excerpt = input.source_excerpt ?? null;
    this.db
      .prepare(
        "INSERT INTO case_deadline (id, cabinet_id, case_id, label, due_date, is_seed, created_at, kind, source_document_id, source_excerpt) VALUES (?,?,?,?,?,?,?,?,?,?)",
      )
      .run(id, input.cabinet_id, input.case_id, input.label, input.due_date, input.is_seed ? 1 : 0, created_at, kind, source_document_id, source_excerpt);
    return {
      id,
      cabinet_id: input.cabinet_id,
      case_id: input.case_id,
      label: input.label,
      due_date: input.due_date,
      created_at,
      kind,
      source_document_id,
      source_excerpt,
      done_at: null,
    };
  }

  /** `done: true` date la clôture ; `done: false` la remet à NULL. null si l'échéance n'existe pas. */
  update(args: {
    id: string;
    cabinet_id: string;
    case_id: string;
    label?: string | undefined;
    due_date?: string | undefined;
    kind?: DeadlineKind | undefined;
    done?: boolean | undefined;
  }): CaseDeadline | null {
    const current = this.get(args);
    if (!current) return null;
    const next = {
      label: args.label ?? current.label,
      due_date: args.due_date ?? current.due_date,
      kind: args.kind ?? current.kind,
      done_at: args.done === undefined ? current.done_at : args.done ? new Date().toISOString() : null,
    };
    this.db
      .prepare(
        "UPDATE case_deadline SET label = ?, due_date = ?, kind = ?, done_at = ? WHERE id = ? AND cabinet_id = ? AND case_id = ?",
      )
      .run(next.label, next.due_date, next.kind, next.done_at, args.id, args.cabinet_id, args.case_id);
    return { ...current, ...next };
  }

  delete(args: { id: string; cabinet_id: string; case_id: string }): boolean {
    const res = this.db
      .prepare(
        "DELETE FROM case_deadline WHERE id = ? AND cabinet_id = ? AND case_id = ?",
      )
      .run(args.id, args.cabinet_id, args.case_id);
    return res.changes > 0;
  }
}

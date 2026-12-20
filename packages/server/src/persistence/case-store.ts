import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { z } from "zod";
import { ConflictHitSchema, type ConflictHit } from "../api/v1/praxia/conflicts/types.js";
import type { CaseStore } from "../api/v1/praxia/context.js";
import type {
  CaseClientRole,
  CaseCreateRequest,
  CaseListQuery,
  CaseListResponse,
  CaseSummary,
} from "../api/v1/praxia/types.js";
import { ClientStore } from "./client-store.js";

interface CaseRow {
  id: string;
  client_id: string | null;
  reference: string;
  client_name: string;
  matter: string;
  sensitivity: string;
  jurisdiction_id: string | null;
  workflow_status: string;
  client_role: string | null;
  opposing_party: string | null;
  court: string | null;
  opposing_counsel: string | null;
  closed_at: string | null;
  closure_reason: string | null;
  retain_until: string | null;
  conflict_checked_at: string | null;
  conflict_hits: string | null;
  created_at: string;
}

const CASE_COLUMNS =
  "id, client_id, reference, client_name, matter, sensitivity, jurisdiction_id, workflow_status, client_role, opposing_party, court, opposing_counsel, closed_at, closure_reason, retain_until, conflict_checked_at, conflict_hits, created_at";

function parseHits(raw: string | null): ConflictHit[] | null {
  if (!raw) return null;
  try {
    const parsed = z.array(ConflictHitSchema).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function toSummary(row: CaseRow): CaseSummary {
  return {
    id: row.id,
    client_id: row.client_id,
    reference: row.reference,
    client_name: row.client_name,
    matter: row.matter,
    sensitivity: row.sensitivity as CaseSummary["sensitivity"],
    jurisdiction_id: row.jurisdiction_id as CaseSummary["jurisdiction_id"],
    client_role: row.client_role as CaseClientRole | null,
    opposing_party: row.opposing_party,
    court: row.court,
    opposing_counsel: row.opposing_counsel,
    closed_at: row.closed_at,
    closure_reason: row.closure_reason,
    retain_until: row.retain_until,
    conflict_checked_at: row.conflict_checked_at,
    conflict_hits: parseHits(row.conflict_hits),
    workflow_status: row.workflow_status,
    created_at: row.created_at,
    pieces_count: 0,
  };
}

export class SqlCipherCaseStore implements CaseStore {
  constructor(private readonly db: DatabaseType) {}

  create(
    input: CaseCreateRequest & { cabinet_id: string; created_by_id: number; client_id?: string },
  ): Promise<CaseSummary> {
    const explicitClientId = input.client_id?.trim();
    if (input.client_id !== undefined && !explicitClientId) {
      return Promise.reject(new Error("client_id is required"));
    }
    const clientId =
      explicitClientId ??
      new ClientStore(this.db).findOrCreateByName({
        cabinet_id: input.cabinet_id,
        name: input.client_name,
      }).id;
    const id = randomUUID();
    const created_at = new Date().toISOString();
    const workflow_status = "intake";
    this.db
      .prepare(
        `INSERT INTO case_file (id, cabinet_id, client_id, reference, client_name, matter, sensitivity, jurisdiction_id, workflow_status, client_role, opposing_party, court, opposing_counsel, conflict_checked_at, conflict_hits, created_by_id, is_seed, created_at)
         VALUES (@id, @cabinet_id, @client_id, @reference, @client_name, @matter, @sensitivity, @jurisdiction_id, @workflow_status, @client_role, @opposing_party, @court, @opposing_counsel, @conflict_checked_at, @conflict_hits, @created_by_id, 0, @created_at)`,
      )
      .run({
        id,
        cabinet_id: input.cabinet_id,
        client_id: clientId,
        reference: input.reference,
        client_name: input.client_name,
        matter: input.matter,
        sensitivity: input.sensitivity,
        jurisdiction_id: input.jurisdiction_id,
        workflow_status,
        client_role: input.client_role ?? null,
        opposing_party: input.opposing_party ?? null,
        court: input.court ?? null,
        opposing_counsel: input.opposing_counsel ?? null,
        conflict_checked_at: input.conflict_checked_at ?? null,
        conflict_hits: input.conflict_hits ? JSON.stringify(input.conflict_hits) : null,
        created_by_id: input.created_by_id,
        created_at,
      });
    return Promise.resolve({
      id,
      client_id: clientId,
      reference: input.reference,
      client_name: input.client_name,
      matter: input.matter,
      sensitivity: input.sensitivity,
      jurisdiction_id: input.jurisdiction_id,
      client_role: input.client_role ?? null,
      opposing_party: input.opposing_party ?? null,
      court: input.court ?? null,
      opposing_counsel: input.opposing_counsel ?? null,
      closed_at: null,
      closure_reason: null,
      retain_until: null,
      conflict_checked_at: input.conflict_checked_at ?? null,
      conflict_hits: input.conflict_hits ?? null,
      workflow_status,
      created_at,
      pieces_count: 0,
    });
  }

  list(query: CaseListQuery & { cabinet_id: string; user_id: number; isAdmin: boolean }): Promise<CaseListResponse> {
    const rows = this.db
      .prepare(
        `SELECT ${CASE_COLUMNS}
         FROM case_file WHERE cabinet_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`,
      )
      .all(query.cabinet_id, query.limit) as CaseRow[];
    return Promise.resolve({ data: rows.map(toSummary), next_cursor: null });
  }

  listAll(args: { cabinet_id: string }): Promise<CaseSummary[]> {
    const rows = this.db
      .prepare(`SELECT ${CASE_COLUMNS} FROM case_file WHERE cabinet_id = ? ORDER BY created_at DESC, id DESC`)
      .all(args.cabinet_id) as CaseRow[];
    return Promise.resolve(rows.map(toSummary));
  }

  get(args: { id: string; cabinet_id: string }): Promise<CaseSummary | null> {
    const row = this.db
      .prepare(
        `SELECT ${CASE_COLUMNS}
         FROM case_file WHERE id = ? AND cabinet_id = ?`,
      )
      .get(args.id, args.cabinet_id) as CaseRow | undefined;
    return Promise.resolve(row ? toSummary(row) : null);
  }

  update(input: {
    id: string;
    cabinet_id: string;
    reference: string;
    client_name: string;
    matter: string;
    jurisdiction_id: string | null;
    client_role?: CaseClientRole | null;
    opposing_party?: string | null;
    court?: string | null;
    opposing_counsel?: string | null;
  }): Promise<CaseSummary | null> {
    // Champs de représentation : absents = inchangés, null = effacés.
    const extra = (["client_role", "opposing_party", "court", "opposing_counsel"] as const).filter(
      (k) => input[k] !== undefined,
    );
    const sets = [
      "reference = @reference",
      "client_name = @client_name",
      "matter = @matter",
      "jurisdiction_id = @jurisdiction_id",
      ...extra.map((k) => `${k} = @${k}`),
    ];
    const params: Record<string, unknown> = {
      id: input.id,
      cabinet_id: input.cabinet_id,
      reference: input.reference,
      client_name: input.client_name,
      matter: input.matter,
      jurisdiction_id: input.jurisdiction_id,
    };
    for (const k of extra) params[k] = input[k] ?? null;
    const result = this.db
      .prepare(`UPDATE case_file SET ${sets.join(", ")} WHERE id = @id AND cabinet_id = @cabinet_id`)
      .run(params);
    if (result.changes === 0) return Promise.resolve(null);
    return this.get({ id: input.id, cabinet_id: input.cabinet_id });
  }

  updateWorkflowStatus(args: {
    id: string;
    cabinet_id: string;
    workflow_status: string;
    closure_reason?: string;
    retain_until?: string;
  }): Promise<CaseSummary | null> {
    // Clôture : date du jour (locale) + motif + conservation ; toute autre étape remet les trois à NULL.
    const closing = args.workflow_status === "closed";
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const result = this.db
      .prepare(
        `UPDATE case_file SET workflow_status = ?, closed_at = ?, closure_reason = ?, retain_until = ? WHERE id = ? AND cabinet_id = ?`,
      )
      .run(
        args.workflow_status,
        closing ? today : null,
        closing ? (args.closure_reason ?? null) : null,
        closing ? (args.retain_until ?? null) : null,
        args.id,
        args.cabinet_id,
      );
    if (result.changes === 0) return Promise.resolve(null);
    return this.get({ id: args.id, cabinet_id: args.cabinet_id });
  }

  delete(args: { id: string; cabinet_id: string }): Promise<boolean> {
    // TODO(cleanup): on-disk document dir under dataDir/case-documents/<id> is left orphaned; wire fs cleanup in a later task.
    // case_deadline et case_task n'ont pas de FK ON DELETE CASCADE : on les supprime avec
    // l'affaire, dans la même transaction (une échéance garde un extrait de pièce).
    const removed = this.db.transaction(() => {
      const result = this.db
        .prepare(`DELETE FROM case_file WHERE id = ? AND cabinet_id = ?`)
        .run(args.id, args.cabinet_id);
      if (result.changes === 0) return false;
      this.db.prepare(`DELETE FROM case_deadline WHERE case_id = ? AND cabinet_id = ?`).run(args.id, args.cabinet_id);
      this.db.prepare(`DELETE FROM case_task WHERE case_id = ? AND cabinet_id = ?`).run(args.id, args.cabinet_id);
      return true;
    })();
    return Promise.resolve(removed);
  }

  audit(_args: { id: string; cabinet_id: string; limit: number }): Promise<Array<Record<string, unknown>>> {
    // Audit branché dans un plan ultérieur (table audit_log + @praxia/audit). Vide pour l'instant.
    return Promise.resolve([]);
  }

  complianceCounts(args: { cabinet_id: string }): Promise<{ total: number; withJurisdiction: number }> {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                COUNT(jurisdiction_id) AS withJurisdiction
         FROM case_file WHERE cabinet_id = ?`,
      )
      .get(args.cabinet_id) as { total: number; withJurisdiction: number };
    return Promise.resolve({ total: row.total, withJurisdiction: row.withJurisdiction });
  }
}

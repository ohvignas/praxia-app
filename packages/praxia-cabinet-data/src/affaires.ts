import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { parseEmailsJson } from "./json-emails.js";

export interface AffaireSummary {
  id: string;
  cabinetId: string;
  clientId: string | null;
  reference: string;
  clientName: string;
  matter: string;
  sensitivity: string;
  jurisdictionId: string | null;
  createdAt: string;
}

export interface AffaireDetail {
  affaire: AffaireSummary;
  client: { id: string; name: string; emails: string[] } | null;
}

interface CaseRow {
  id: string;
  cabinet_id: string;
  client_id: string | null;
  reference: string;
  client_name: string;
  matter: string;
  sensitivity: string;
  jurisdiction_id: string | null;
  created_at: string;
}

function toAffaire(row: CaseRow): AffaireSummary {
  return {
    id: row.id,
    cabinetId: row.cabinet_id,
    clientId: row.client_id,
    reference: row.reference,
    clientName: row.client_name,
    matter: row.matter,
    sensitivity: row.sensitivity,
    jurisdictionId: row.jurisdiction_id,
    createdAt: row.created_at,
  };
}

function escapeLike(term: string): string {
  return term.replaceAll("%", "\\%").replaceAll("_", "\\_");
}

export function searchAffaires(
  db: DatabaseType,
  args: { cabinetId: string; query: string; limit?: number },
): AffaireSummary[] {
  const limit = Math.min(args.limit ?? 10, 50);
  const q = args.query.trim();
  if (!q) return [];
  const like = `%${escapeLike(q)}%`;
  const rows = db
    .prepare(
      `SELECT id, cabinet_id, client_id, reference, client_name, matter, sensitivity, jurisdiction_id, created_at
       FROM case_file
       WHERE cabinet_id = ?
         AND (reference LIKE ? ESCAPE '\\' OR matter LIKE ? ESCAPE '\\' OR client_name LIKE ? ESCAPE '\\')
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .all(args.cabinetId, like, like, like, limit) as CaseRow[];
  return rows.map(toAffaire);
}

export function getAffaire(
  db: DatabaseType,
  args: { cabinetId: string; affaireId: string },
): AffaireDetail | null {
  const row = db
    .prepare(
      `SELECT id, cabinet_id, client_id, reference, client_name, matter, sensitivity, jurisdiction_id, created_at
       FROM case_file WHERE id = ? AND cabinet_id = ?`,
    )
    .get(args.affaireId, args.cabinetId) as CaseRow | undefined;
  if (!row) return null;

  let client: AffaireDetail["client"] = null;
  if (row.client_id) {
    const c = db
      .prepare("SELECT id, name, emails FROM client WHERE id = ? AND cabinet_id = ?")
      .get(row.client_id, args.cabinetId) as { id: string; name: string; emails: string } | undefined;
    if (c) {
      client = { id: c.id, name: c.name, emails: parseEmailsJson(c.emails) };
    }
  }

  return { affaire: toAffaire(row), client };
}

export function listAffairesByClientId(
  db: DatabaseType,
  args: { cabinetId: string; clientId: string },
): AffaireSummary[] {
  const rows = db
    .prepare(
      `SELECT id, cabinet_id, client_id, reference, client_name, matter, sensitivity, jurisdiction_id, created_at
       FROM case_file
       WHERE cabinet_id = ? AND client_id = ?
       ORDER BY created_at DESC`,
    )
    .all(args.cabinetId, args.clientId) as CaseRow[];
  return rows.map(toAffaire);
}

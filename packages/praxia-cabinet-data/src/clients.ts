import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { normalizeEmail } from "./normalize-email.js";
import { parseEmailsJson } from "./json-emails.js";

export type ClientKind = "person" | "company";

export interface CabinetClient {
  id: string;
  cabinetId: string;
  name: string;
  kind: ClientKind;
  contact: string | null;
  phone: string | null;
  emails: string[];
  addressLine: string | null;
  postalCode: string | null;
  city: string | null;
  siret: string | null;
  notes: string | null;
  createdAt: string;
}

export interface ClientAffaireSummary {
  id: string;
  reference: string;
  matter: string;
  createdAt: string;
}

interface ClientRow {
  id: string;
  cabinet_id: string;
  name: string;
  kind: string;
  contact: string | null;
  phone: string | null;
  emails: string;
  address_line: string | null;
  postal_code: string | null;
  city: string | null;
  siret: string | null;
  notes: string | null;
  created_at: string;
}

const CLIENT_COLUMNS =
  "id, cabinet_id, name, kind, contact, phone, emails, address_line, postal_code, city, siret, notes, created_at";

function toClient(row: ClientRow): CabinetClient {
  return {
    id: row.id,
    cabinetId: row.cabinet_id,
    name: row.name,
    kind: row.kind === "company" ? "company" : "person",
    contact: row.contact,
    phone: row.phone,
    emails: parseEmailsJson(row.emails),
    addressLine: row.address_line,
    postalCode: row.postal_code,
    city: row.city,
    siret: row.siret,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

function escapeLike(term: string): string {
  return term.replaceAll("%", "\\%").replaceAll("_", "\\_");
}

export function searchClients(
  db: DatabaseType,
  args: { cabinetId: string; query: string; limit?: number },
): CabinetClient[] {
  const limit = Math.min(args.limit ?? 10, 50);
  const q = args.query.trim();
  if (!q) return [];
  const like = `%${escapeLike(q)}%`;
  const rows = db
    .prepare(
      `SELECT ${CLIENT_COLUMNS}
       FROM client
       WHERE cabinet_id = ? AND (name LIKE ? ESCAPE '\\' OR emails LIKE ? ESCAPE '\\' OR siret LIKE ? ESCAPE '\\')
       ORDER BY name ASC
       LIMIT ?`,
    )
    .all(args.cabinetId, like, like, like, limit) as ClientRow[];
  return rows.map(toClient);
}

export function getClient(
  db: DatabaseType,
  args: { cabinetId: string; clientId: string },
): { client: CabinetClient; affaires: ClientAffaireSummary[] } | null {
  const row = db
    .prepare(`SELECT ${CLIENT_COLUMNS} FROM client WHERE id = ? AND cabinet_id = ?`)
    .get(args.clientId, args.cabinetId) as ClientRow | undefined;
  if (!row) return null;

  const affaires = db
    .prepare(
      `SELECT id, reference, matter, created_at
       FROM case_file
       WHERE client_id = ? AND cabinet_id = ?
       ORDER BY created_at DESC`,
    )
    .all(args.clientId, args.cabinetId) as Array<{
      id: string;
      reference: string;
      matter: string;
      created_at: string;
    }>;

  return {
    client: toClient(row),
    affaires: affaires.map((a) => ({
      id: a.id,
      reference: a.reference,
      matter: a.matter,
      createdAt: a.created_at,
    })),
  };
}

export function findClientsByEmail(
  db: DatabaseType,
  args: { cabinetId: string; email: string },
): CabinetClient[] {
  const normalized = normalizeEmail(args.email);
  if (!normalized) return [];
  const rows = db
    .prepare(`SELECT ${CLIENT_COLUMNS} FROM client WHERE cabinet_id = ?`)
    .all(args.cabinetId) as ClientRow[];
  return rows.filter((r) => parseEmailsJson(r.emails).includes(normalized)).map(toClient);
}

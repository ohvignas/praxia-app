import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { emailFromContact, parseEmailsJson, serializeEmailsJson } from "./client-email-utils.js";

export type ClientKind = "person" | "company";
export type ClientKycRisk = "faible" | "normal" | "eleve";

export interface Client {
  id: string;
  cabinet_id: string;
  name: string;
  kind: ClientKind;
  contact: string | null;
  phone: string | null;
  emails: string[];
  address_line: string | null;
  postal_code: string | null;
  city: string | null;
  siret: string | null;
  notes: string | null;
  kyc_id_type: string | null;
  kyc_id_reference: string | null;
  kyc_verified_at: string | null;
  kyc_verified_by: string | null;
  kyc_beneficial_owner: string | null;
  kyc_risk: ClientKycRisk | null;
  kyc_notes: string | null;
  created_at: string;
}

export interface ClientAffaireSummary {
  id: string;
  reference: string;
  matter: string;
  workflow_status: string;
  created_at: string;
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
  kyc_id_type: string | null;
  kyc_id_reference: string | null;
  kyc_verified_at: string | null;
  kyc_verified_by: string | null;
  kyc_beneficial_owner: string | null;
  kyc_risk: string | null;
  kyc_notes: string | null;
  created_at: string;
}

const CLIENT_COLUMNS =
  "id, cabinet_id, name, kind, contact, phone, emails, address_line, postal_code, city, siret, notes, kyc_id_type, kyc_id_reference, kyc_verified_at, kyc_verified_by, kyc_beneficial_owner, kyc_risk, kyc_notes, created_at";

function toClient(row: ClientRow): Client {
  return {
    id: row.id,
    cabinet_id: row.cabinet_id,
    name: row.name,
    kind: row.kind === "company" ? "company" : "person",
    contact: row.contact,
    phone: row.phone,
    emails: parseEmailsJson(row.emails),
    address_line: row.address_line,
    postal_code: row.postal_code,
    city: row.city,
    siret: row.siret,
    notes: row.notes,
    kyc_id_type: row.kyc_id_type,
    kyc_id_reference: row.kyc_id_reference,
    kyc_verified_at: row.kyc_verified_at,
    kyc_verified_by: row.kyc_verified_by,
    kyc_beneficial_owner: row.kyc_beneficial_owner,
    kyc_risk:
      row.kyc_risk === "faible" || row.kyc_risk === "normal" || row.kyc_risk === "eleve" ? row.kyc_risk : null,
    kyc_notes: row.kyc_notes,
    created_at: row.created_at,
  };
}

export class ClientStore {
  constructor(private readonly db: DatabaseType) {}

  create(input: {
    cabinet_id: string;
    name: string;
    kind?: ClientKind;
    contact: string | null;
    phone?: string | null;
    emails?: readonly string[];
    address_line?: string | null;
    postal_code?: string | null;
    city?: string | null;
    siret?: string | null;
    notes?: string | null;
    is_seed?: boolean;
  }): Client {
    const id = randomUUID();
    const created_at = new Date().toISOString();
    const kind = input.kind ?? "person";
    const phone = input.phone ?? null;
    const address_line = input.address_line ?? null;
    const postal_code = input.postal_code ?? null;
    const city = input.city ?? null;
    const siret = input.siret ?? null;
    const notes = input.notes ?? null;
    let emails = input.emails ? [...input.emails] : [];
    if (emails.length === 0) {
      const fromContact = emailFromContact(input.contact);
      if (fromContact) emails = [fromContact];
    }
    const emailsJson = serializeEmailsJson(emails);
    this.db
      .prepare(
        `INSERT INTO client (id, cabinet_id, name, kind, contact, phone, emails, address_line, postal_code, city, siret, notes, is_seed, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        input.cabinet_id,
        input.name,
        kind,
        input.contact,
        phone,
        emailsJson,
        address_line,
        postal_code,
        city,
        siret,
        notes,
        input.is_seed ? 1 : 0,
        created_at,
      );
    return {
      id,
      cabinet_id: input.cabinet_id,
      name: input.name,
      kind,
      contact: input.contact,
      phone,
      emails: parseEmailsJson(emailsJson),
      address_line,
      postal_code,
      city,
      siret,
      notes,
      kyc_id_type: null,
      kyc_id_reference: null,
      kyc_verified_at: null,
      kyc_verified_by: null,
      kyc_beneficial_owner: null,
      kyc_risk: null,
      kyc_notes: null,
      created_at,
    };
  }

  get(args: { id: string; cabinet_id: string }): Client | null {
    const row = this.db
      .prepare(`SELECT ${CLIENT_COLUMNS} FROM client WHERE id = ? AND cabinet_id = ?`)
      .get(args.id, args.cabinet_id) as ClientRow | undefined;
    return row ? toClient(row) : null;
  }

  list(args: { cabinet_id: string }): Client[] {
    return (
      this.db
        .prepare(`SELECT ${CLIENT_COLUMNS} FROM client WHERE cabinet_id = ? ORDER BY name ASC`)
        .all(args.cabinet_id) as ClientRow[]
    ).map(toClient);
  }

  updateEmails(args: { id: string; cabinet_id: string; emails: readonly string[] }): Client | null {
    const emailsJson = serializeEmailsJson(args.emails);
    const res = this.db
      .prepare(`UPDATE client SET emails = ? WHERE id = ? AND cabinet_id = ?`)
      .run(emailsJson, args.id, args.cabinet_id);
    if (res.changes === 0) return null;
    return this.get({ id: args.id, cabinet_id: args.cabinet_id });
  }

  update(args: {
    id: string;
    cabinet_id: string;
    patch: Partial<
      Pick<
        Client,
        | "name"
        | "kind"
        | "contact"
        | "phone"
        | "emails"
        | "address_line"
        | "postal_code"
        | "city"
        | "siret"
        | "notes"
        | "kyc_id_type"
        | "kyc_id_reference"
        | "kyc_verified_at"
        | "kyc_verified_by"
        | "kyc_beneficial_owner"
        | "kyc_risk"
        | "kyc_notes"
      >
    >;
  }): Client | null {
    const current = this.get(args);
    if (!current) return null;
    const next = {
      name: args.patch.name ?? current.name,
      kind: args.patch.kind ?? current.kind,
      contact: args.patch.contact !== undefined ? args.patch.contact : current.contact,
      phone: args.patch.phone !== undefined ? args.patch.phone : current.phone,
      emails: args.patch.emails ?? current.emails,
      address_line: args.patch.address_line !== undefined ? args.patch.address_line : current.address_line,
      postal_code: args.patch.postal_code !== undefined ? args.patch.postal_code : current.postal_code,
      city: args.patch.city !== undefined ? args.patch.city : current.city,
      siret: args.patch.siret !== undefined ? args.patch.siret : current.siret,
      notes: args.patch.notes !== undefined ? args.patch.notes : current.notes,
      kyc_id_type: args.patch.kyc_id_type !== undefined ? args.patch.kyc_id_type : current.kyc_id_type,
      kyc_id_reference:
        args.patch.kyc_id_reference !== undefined ? args.patch.kyc_id_reference : current.kyc_id_reference,
      kyc_verified_at: args.patch.kyc_verified_at !== undefined ? args.patch.kyc_verified_at : current.kyc_verified_at,
      kyc_verified_by: args.patch.kyc_verified_by !== undefined ? args.patch.kyc_verified_by : current.kyc_verified_by,
      kyc_beneficial_owner:
        args.patch.kyc_beneficial_owner !== undefined ? args.patch.kyc_beneficial_owner : current.kyc_beneficial_owner,
      kyc_risk: args.patch.kyc_risk !== undefined ? args.patch.kyc_risk : current.kyc_risk,
      kyc_notes: args.patch.kyc_notes !== undefined ? args.patch.kyc_notes : current.kyc_notes,
    };
    const run = this.db.transaction(() => {
      const res = this.db
        .prepare(
          `UPDATE client SET name = ?, kind = ?, contact = ?, phone = ?, emails = ?, address_line = ?, postal_code = ?, city = ?, siret = ?, notes = ?,
           kyc_id_type = ?, kyc_id_reference = ?, kyc_verified_at = ?, kyc_verified_by = ?, kyc_beneficial_owner = ?, kyc_risk = ?, kyc_notes = ?
           WHERE id = ? AND cabinet_id = ?`,
        )
        .run(
          next.name,
          next.kind,
          next.contact,
          next.phone,
          serializeEmailsJson(next.emails),
          next.address_line,
          next.postal_code,
          next.city,
          next.siret,
          next.notes,
          next.kyc_id_type,
          next.kyc_id_reference,
          next.kyc_verified_at,
          next.kyc_verified_by,
          next.kyc_beneficial_owner,
          next.kyc_risk,
          next.kyc_notes,
          args.id,
          args.cabinet_id,
        );
      if (res.changes === 0) return false;
      if (next.name !== current.name) {
        this.db
          .prepare(`UPDATE case_file SET client_name = ? WHERE client_id = ? AND cabinet_id = ?`)
          .run(next.name, args.id, args.cabinet_id);
      }
      return true;
    });
    if (!run()) return null;
    return this.get({ id: args.id, cabinet_id: args.cabinet_id });
  }

  listAffaires(args: { client_id: string; cabinet_id: string }): ClientAffaireSummary[] {
    return this.db
      .prepare(
        `SELECT id, reference, matter, workflow_status, created_at
         FROM case_file WHERE client_id = ? AND cabinet_id = ?
         ORDER BY created_at DESC`,
      )
      .all(args.client_id, args.cabinet_id) as ClientAffaireSummary[];
  }

  findOrCreateByName(args: { cabinet_id: string; name: string }): Client {
    const normalized = args.name.trim().toLowerCase();
    const existing = this.db
      .prepare(
        `SELECT ${CLIENT_COLUMNS} FROM client WHERE cabinet_id = ? AND lower(trim(name)) = ? LIMIT 1`,
      )
      .get(args.cabinet_id, normalized) as ClientRow | undefined;
    if (existing) return toClient(existing);
    return this.create({ cabinet_id: args.cabinet_id, name: args.name.trim(), contact: null });
  }
}

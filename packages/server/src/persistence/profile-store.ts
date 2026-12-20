import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

/** Identité avocat d'un cabinet (réglages Profil). Une ligne par cabinet. */
export interface Profile {
  cabinet_id: string;
  display_name: string;
  barreau: string;
  toque: string;
  specialties: string[];
  phone: string;
  email: string;
  updated_at: string | null;
}

interface ProfileRow {
  cabinet_id: string;
  display_name: string;
  barreau: string;
  toque: string;
  specialties: string;
  phone: string;
  email: string;
  updated_at: string;
}

function emptyProfile(cabinet_id: string): Profile {
  return {
    cabinet_id,
    display_name: "",
    barreau: "",
    toque: "",
    specialties: [],
    phone: "",
    email: "",
    updated_at: null,
  };
}

function parseSpecialties(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export class ProfileStore {
  constructor(private readonly db: DatabaseType) {}

  /** Retourne le profil du cabinet, ou un profil vide (jamais null). */
  get(args: { cabinet_id: string }): Profile {
    const row = this.db
      .prepare(
        "SELECT cabinet_id, display_name, barreau, toque, specialties, phone, email, updated_at FROM profile WHERE cabinet_id = ?",
      )
      .get(args.cabinet_id) as ProfileRow | undefined;
    if (!row) return emptyProfile(args.cabinet_id);
    return {
      cabinet_id: row.cabinet_id,
      display_name: row.display_name,
      barreau: row.barreau,
      toque: row.toque,
      specialties: parseSpecialties(row.specialties),
      phone: row.phone,
      email: row.email,
      updated_at: row.updated_at,
    };
  }

  /** Crée ou met à jour le profil du cabinet (upsert sur cabinet_id). */
  upsert(input: {
    cabinet_id: string;
    display_name: string;
    barreau: string;
    toque: string;
    specialties: string[];
    phone: string;
    email: string;
  }): Profile {
    const updated_at = new Date().toISOString();
    const specialties = JSON.stringify(input.specialties);
    this.db
      .prepare(
        `INSERT INTO profile (cabinet_id, display_name, barreau, toque, specialties, phone, email, updated_at)
         VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(cabinet_id) DO UPDATE SET
           display_name = excluded.display_name,
           barreau = excluded.barreau,
           toque = excluded.toque,
           specialties = excluded.specialties,
           phone = excluded.phone,
           email = excluded.email,
           updated_at = excluded.updated_at`,
      )
      .run(
        input.cabinet_id,
        input.display_name,
        input.barreau,
        input.toque,
        specialties,
        input.phone,
        input.email,
        updated_at,
      );
    return { ...input, updated_at };
  }
}

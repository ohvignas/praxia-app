import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export interface Cabinet {
  id: string;
  name: string;
  jurisdiction_id: string | null;
  created_at: string;
}

export class CabinetStore {
  constructor(private readonly db: DatabaseType) {}

  create(input: { id?: string; name: string; jurisdiction_id: string | null; is_seed?: boolean }): Cabinet {
    const id = input.id ?? randomUUID();
    const created_at = new Date().toISOString();
    this.db
      .prepare("INSERT INTO cabinet (id, name, jurisdiction_id, is_seed, created_at) VALUES (?,?,?,?,?)")
      .run(id, input.name, input.jurisdiction_id, input.is_seed ? 1 : 0, created_at);
    return { id, name: input.name, jurisdiction_id: input.jurisdiction_id, created_at };
  }

  get(id: string): Cabinet | null {
    const row = this.db
      .prepare("SELECT id, name, jurisdiction_id, created_at FROM cabinet WHERE id = ?")
      .get(id) as Cabinet | undefined;
    return row ?? null;
  }

  /** Met à jour le nom et la juridiction d'un cabinet. Retourne null si absent. */
  update(input: { id: string; name: string; jurisdiction_id: string | null }): Cabinet | null {
    const info = this.db
      .prepare("UPDATE cabinet SET name = ?, jurisdiction_id = ? WHERE id = ?")
      .run(input.name, input.jurisdiction_id, input.id);
    if (info.changes === 0) return null;
    return this.get(input.id);
  }
}

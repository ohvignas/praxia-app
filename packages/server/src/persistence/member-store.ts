import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export type MemberRole = "admin" | "lawyer" | "assistant";
export type SeatStatus = "active" | "invited" | "suspended";

export interface Member {
  id: string;
  cabinet_id: string;
  name: string;
  email: string;
  role: MemberRole;
  seat_status: SeatStatus;
  created_at: string;
}

export class MemberStore {
  constructor(private readonly db: DatabaseType) {}

  create(input: {
    id?: string;
    cabinet_id: string;
    name: string;
    email: string;
    role: MemberRole;
    seat_status?: SeatStatus;
    is_seed?: boolean;
  }): Member {
    const id = input.id ?? randomUUID();
    const created_at = new Date().toISOString();
    const seat_status: SeatStatus = input.seat_status ?? "invited";
    this.db
      .prepare(
        "INSERT INTO member (id, cabinet_id, name, email, role, seat_status, is_seed, created_at) VALUES (?,?,?,?,?,?,?,?)",
      )
      .run(id, input.cabinet_id, input.name, input.email, input.role, seat_status, input.is_seed ? 1 : 0, created_at);
    return { id, cabinet_id: input.cabinet_id, name: input.name, email: input.email, role: input.role, seat_status, created_at };
  }

  list(args: { cabinet_id: string }): Member[] {
    return this.db
      .prepare(
        "SELECT id, cabinet_id, name, email, role, seat_status, created_at FROM member WHERE cabinet_id = ? ORDER BY created_at ASC, name ASC",
      )
      .all(args.cabinet_id) as Member[];
  }
}

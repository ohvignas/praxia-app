import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export interface Message {
  id: string;
  cabinet_id: string;
  author_name: string;
  body: string;
  case_id: string | null;
  read: boolean;
  created_at: string;
}

interface MessageRow {
  id: string;
  cabinet_id: string;
  author_name: string;
  body: string;
  case_id: string | null;
  read: number;
  created_at: string;
}

function toMessage(row: MessageRow): Message {
  return { ...row, read: row.read === 1 };
}

export class MessageStore {
  constructor(private readonly db: DatabaseType) {}

  create(input: {
    id?: string;
    cabinet_id: string;
    author_name: string;
    body: string;
    case_id?: string | null;
    is_seed?: boolean;
  }): Message {
    const id = input.id ?? randomUUID();
    const created_at = new Date().toISOString();
    const case_id = input.case_id ?? null;
    this.db
      .prepare(
        "INSERT INTO message (id, cabinet_id, author_name, body, case_id, read, is_seed, created_at) VALUES (?,?,?,?,?,0,?,?)",
      )
      .run(id, input.cabinet_id, input.author_name, input.body, case_id, input.is_seed ? 1 : 0, created_at);
    return { id, cabinet_id: input.cabinet_id, author_name: input.author_name, body: input.body, case_id, read: false, created_at };
  }

  list(args: { cabinet_id: string }): Message[] {
    const rows = this.db
      .prepare(
        "SELECT id, cabinet_id, author_name, body, case_id, read, created_at FROM message WHERE cabinet_id = ? ORDER BY created_at DESC, id DESC",
      )
      .all(args.cabinet_id) as MessageRow[];
    return rows.map(toMessage);
  }
}

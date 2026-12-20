import { describe, it, expect } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL, SCHEMA_VERSION } from "../../src/persistence/schema.js";

describe("schema v8 — tables mail", () => {
  it("crée les 5 tables mail et bump la version", () => {
    expect(SCHEMA_VERSION).toBe(29);
    const db = new Database(":memory:");
    db.exec(SCHEMA_SQL);
    const tables = (db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as Array<{ name: string }>)
      .map((r) => r.name);
    for (const t of ["mail_account", "mail_folder", "mail_thread", "mail_message", "mail_attachment"]) {
      expect(tables).toContain(t);
    }
    db.close();
  });
});

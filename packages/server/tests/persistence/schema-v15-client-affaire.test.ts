import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { SqlCipherCaseStore } from "../../src/persistence/case-store.js";

function freshDb() {
  const path = join(mkdtempSync(join(tmpdir(), "praxia-v15-")), "praxia.db");
  const db = openPraxiaDb({ path, key: randomBytes(32) });
  db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run("cab-1", "Cab1", 0, "2026-05-28");
  return db;
}

describe("schema v15 client/affaire", () => {
  it("adds client.emails column on migrate", () => {
    const db = freshDb();
    const cols = (db.pragma("table_info(client)") as Array<{ name: string }>).map((c) => c.name);
    expect(cols).toContain("emails");
  });

  it("backfills client_id when reopening db with orphan cases", () => {
    const path = join(mkdtempSync(join(tmpdir(), "praxia-v15-bf-")), "praxia.db");
    const key = randomBytes(32);
    const db = openPraxiaDb({ path, key });
    db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run("cab-1", "Cab1", 0, "2026-05-28");
    const caseId = randomUUID();
    db.prepare(
      `INSERT INTO case_file (id, cabinet_id, client_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at)
       VALUES (?, 'cab-1', NULL, 'REF-1', 'Dupont SARL', 'Affaire', 'medium', 1, 0, '2026-01-01')`,
    ).run(caseId);
    db.close();

    const db2 = openPraxiaDb({ path, key });
    const row = db2
      .prepare("SELECT client_id FROM case_file WHERE id = ?")
      .get(caseId) as { client_id: string };
    expect(row.client_id).toBeTruthy();
    const client = db2.prepare("SELECT name FROM client WHERE id = ?").get(row.client_id) as { name: string };
    expect(client.name).toBe("Dupont SARL");
  });

  it("requires client_id when creating a new case", async () => {
    const db = freshDb();
    const store = new SqlCipherCaseStore(db);
    await expect(
      store.create({
        reference: "X",
        client_id: "",
        client_name: "Y",
        matter: "Dossier client",
        sensitivity: "medium",
        jurisdiction_id: null,
        cabinet_id: "cab-1",
        created_by_id: 1,
      }),
    ).rejects.toThrow("client_id is required");
  });
});

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { ClientStore } from "../../src/persistence/client-store.js";
import { SqlCipherCaseStore } from "../../src/persistence/case-store.js";

function freshStores() {
  const path = join(mkdtempSync(join(tmpdir(), "praxia-ca-")), "praxia.db");
  const db = openPraxiaDb({ path, key: randomBytes(32) });
  db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run("cab-1", "Cab1", 0, "2026-05-28");
  return {
    db,
    clients: new ClientStore(db),
    cases: new SqlCipherCaseStore(db),
  };
}

describe("ClientStore + CaseStore client/affaire", () => {
  it("get, updateEmails, listAffaires", async () => {
    const { clients, cases } = freshStores();
    const client = clients.create({ cabinet_id: "cab-1", name: "Bernard", contact: "a@bernard.fr" });
    expect(client.emails).toEqual(["a@bernard.fr"]);

    const updated = clients.updateEmails({ id: client.id, cabinet_id: "cab-1", emails: ["x@y.fr", "a@bernard.fr"] });
    expect(updated?.emails).toEqual(["x@y.fr", "a@bernard.fr"]);

    await cases.create({
      reference: "2024/001",
      client_id: client.id,
      client_name: client.name,
      matter: "Litige",
      sensitivity: "medium",
      jurisdiction_id: null,
      cabinet_id: "cab-1",
      created_by_id: 1,
    });

    const affaires = clients.listAffaires({ client_id: client.id, cabinet_id: "cab-1" });
    expect(affaires).toHaveLength(1);
    expect(affaires[0]?.reference).toBe("2024/001");
    expect(affaires[0]?.workflow_status).toBe("intake");
  });

  it("updateWorkflowStatus changes kanban column", async () => {
    const { clients, cases } = freshStores();
    const client = clients.create({ cabinet_id: "cab-1", name: "Client", contact: null });
    const created = await cases.create({
      reference: "REF-2",
      client_id: client.id,
      client_name: client.name,
      matter: "Contentieux",
      sensitivity: "medium",
      jurisdiction_id: null,
      cabinet_id: "cab-1",
      created_by_id: 1,
    });
    expect(created.workflow_status).toBe("intake");

    const moved = await cases.updateWorkflowStatus({
      id: created.id,
      cabinet_id: "cab-1",
      workflow_status: "hearing",
    });
    expect(moved?.workflow_status).toBe("hearing");
  });

  it("findOrCreateByName is idempotent", () => {
    const { clients } = freshStores();
    const a = clients.findOrCreateByName({ cabinet_id: "cab-1", name: "SCI Tilleuls" });
    const b = clients.findOrCreateByName({ cabinet_id: "cab-1", name: "sci tilleuls" });
    expect(a.id).toBe(b.id);
  });

  it("create case persists client_id", async () => {
    const { clients, cases } = freshStores();
    const client = clients.create({ cabinet_id: "cab-1", name: "Client", contact: null });
    const created = await cases.create({
      reference: "REF",
      client_id: client.id,
      client_name: client.name,
      matter: "Dossier client",
      sensitivity: "medium",
      jurisdiction_id: null,
      cabinet_id: "cab-1",
      created_by_id: 1,
    });
    expect(created.client_id).toBe(client.id);
  });
  it("update(name) propage case_file.client_name du même cabinet", async () => {
    const { db, clients, cases } = freshStores();
    db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run("cab-2", "Cab2", 0, "2026-05-28");
    const client = clients.create({ cabinet_id: "cab-1", name: "Dupont", contact: null });
    for (const reference of ["REF-A", "REF-B"]) {
      await cases.create({
        reference,
        client_id: client.id,
        client_name: client.name,
        matter: "Litige",
        sensitivity: "medium",
        jurisdiction_id: null,
        cabinet_id: "cab-1",
        created_by_id: 1,
      });
    }
    db.prepare(
      `INSERT INTO case_file (id, cabinet_id, client_id, reference, client_name, matter, sensitivity, workflow_status, created_by_id, is_seed, created_at)
       VALUES ('other-cab', 'cab-2', ?, 'REF-X', 'Dupont', 'Autre', 'medium', 'intake', 1, 0, '2026-05-28')`,
    ).run(client.id);

    clients.update({ id: client.id, cabinet_id: "cab-1", patch: { name: "Dupont SARL" } });

    const rows = db
      .prepare(`SELECT reference, client_name FROM case_file WHERE client_id = ? ORDER BY reference`)
      .all(client.id) as Array<{ reference: string; client_name: string }>;
    expect(rows).toEqual([
      { reference: "REF-A", client_name: "Dupont SARL" },
      { reference: "REF-B", client_name: "Dupont SARL" },
      { reference: "REF-X", client_name: "Dupont" },
    ]);
  });
});

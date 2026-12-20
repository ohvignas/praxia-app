import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { SqlCipherCaseStore } from "../../src/persistence/case-store.js";

let dataDir: string;
let store: SqlCipherCaseStore;
let db: ReturnType<typeof openPraxiaDb>;

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "praxia-cs-del-"));
  db = openPraxiaDb({ path: join(dataDir, "praxia.db"), key: randomBytes(32) });
  db.prepare(`INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1','C',0,'2026-01-01')`).run();
  store = new SqlCipherCaseStore(db);
  await store.create({
    reference: "2024/0190",
    client_name: "SCI",
    matter: "Dossier client",
    sensitivity: "medium",
    jurisdiction_id: null,
    cabinet_id: "cab-1",
    created_by_id: 42,
  });
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe("SqlCipherCaseStore.delete", () => {
  it("removes the case and returns true", async () => {
    const id = (await store.list({ cabinet_id: "cab-1", user_id: 42, isAdmin: true, limit: 50 })).data[0]!.id;
    expect(await store.delete({ id, cabinet_id: "cab-1" })).toBe(true);
    expect(await store.get({ id, cabinet_id: "cab-1" })).toBeNull();
  });
  it("M-1 : supprime aussi les échéances et les tâches de l'affaire, pas celles des autres", async () => {
    const other = await store.create({
      reference: "2024/0191",
      client_name: "Autre",
      matter: "Autre dossier",
      sensitivity: "medium",
      jurisdiction_id: null,
      cabinet_id: "cab-1",
      created_by_id: 42,
    });
    const list = (await store.list({ cabinet_id: "cab-1", user_id: 42, isAdmin: true, limit: 50 })).data;
    const id = list.find((c) => c.id !== other.id)!.id;
    for (const caseId of [id, other.id]) {
      db.prepare(
        "INSERT INTO case_deadline (id, cabinet_id, case_id, label, due_date, created_at, source_excerpt) VALUES (?,?,?,?,?,?,?)",
      ).run(`d-${caseId}`, "cab-1", caseId, "Audience", "2027-01-19", "2026-11-14", "extrait de pièce");
      db.prepare("INSERT INTO case_task (id, cabinet_id, case_id, title, created_at) VALUES (?,?,?,?,?)").run(
        `t-${caseId}`,
        "cab-1",
        caseId,
        "Relancer",
        "2026-11-14",
      );
    }
    expect(await store.delete({ id, cabinet_id: "cab-1" })).toBe(true);
    const count = (table: string, caseId: string) =>
      (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE case_id = ?`).get(caseId) as { n: number }).n;
    expect(count("case_deadline", id)).toBe(0);
    expect(count("case_task", id)).toBe(0);
    expect(count("case_deadline", other.id)).toBe(1);
    expect(count("case_task", other.id)).toBe(1);
  });

  it("M-1 : une affaire d'un autre cabinet garde ses échéances", async () => {
    const id = (await store.list({ cabinet_id: "cab-1", user_id: 42, isAdmin: true, limit: 50 })).data[0]!.id;
    db.prepare(
      "INSERT INTO case_deadline (id, cabinet_id, case_id, label, due_date, created_at) VALUES ('d1','cab-1',?,?,?,?)",
    ).run(id, "Audience", "2027-01-19", "2026-11-14");
    expect(await store.delete({ id, cabinet_id: "cab-2" })).toBe(false);
    expect((db.prepare("SELECT COUNT(*) AS n FROM case_deadline").get() as { n: number }).n).toBe(1);
  });

  it("returns false for an unknown id", async () => {
    expect(await store.delete({ id: "nope", cabinet_id: "cab-1" })).toBe(false);
  });
  it("does not delete a case belonging to another cabinet", async () => {
    const id = (await store.list({ cabinet_id: "cab-1", user_id: 42, isAdmin: true, limit: 50 })).data[0]!.id;
    expect(await store.delete({ id, cabinet_id: "cab-2" })).toBe(false);
    expect(await store.get({ id, cabinet_id: "cab-1" })).not.toBeNull();
  });
});

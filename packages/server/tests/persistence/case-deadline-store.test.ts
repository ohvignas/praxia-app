import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { SqlCipherDeadlineStore } from "../../src/persistence/case-deadline-store.js";

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "praxia-deadline-"));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

function openDb() {
  const db = openPraxiaDb({ path: join(dataDir, "praxia.db"), key: randomBytes(32) });
  db.prepare(`INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1','C1',0,'2026-01-01')`).run();
  db.prepare(`INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-2','C2',0,'2026-01-01')`).run();
  return db;
}

describe("SqlCipherDeadlineStore", () => {
  it("creates a deadline and lists it under its case", () => {
    const db = openDb();
    const store = new SqlCipherDeadlineStore(db);

    const created = store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "Audience de mise en état", due_date: "2026-06-15" });
    expect(created.id).toBeTruthy();
    expect(created.label).toBe("Audience de mise en état");
    expect(created.due_date).toBe("2026-06-15");

    const list = store.list({ cabinet_id: "cab-1", case_id: "case-a" });
    expect(list).toHaveLength(1);
    expect(list[0]?.label).toBe("Audience de mise en état");
    db.close();
  });

  it("list is ordered by due_date ASC", () => {
    const db = openDb();
    const store = new SqlCipherDeadlineStore(db);

    store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "Late", due_date: "2026-12-01" });
    store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "Early", due_date: "2026-01-01" });
    store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "Mid", due_date: "2026-06-15" });

    const list = store.list({ cabinet_id: "cab-1", case_id: "case-a" });
    expect(list[0]?.label).toBe("Early");
    expect(list[1]?.label).toBe("Mid");
    expect(list[2]?.label).toBe("Late");
    db.close();
  });

  it("delete removes the deadline and returns true, returns false for unknown id", () => {
    const db = openDb();
    const store = new SqlCipherDeadlineStore(db);

    const d = store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "Effacer", due_date: "2026-07-01" });
    expect(store.delete({ id: d.id, cabinet_id: "cab-1", case_id: "case-a" })).toBe(true);
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-a" })).toHaveLength(0);
    expect(store.delete({ id: d.id, cabinet_id: "cab-1", case_id: "case-a" })).toBe(false);
    db.close();
  });

  it("cross-cabinet isolation: wrong cabinet_id cannot see or delete", () => {
    const db = openDb();
    const store = new SqlCipherDeadlineStore(db);

    const d = store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "Secret", due_date: "2026-09-01" });

    // cab-2 cannot list cab-1's deadlines
    expect(store.list({ cabinet_id: "cab-2", case_id: "case-a" })).toHaveLength(0);

    // cab-2 cannot delete cab-1's deadline
    expect(store.delete({ id: d.id, cabinet_id: "cab-2", case_id: "case-a" })).toBe(false);
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-a" })).toHaveLength(1);

    db.close();
  });

  it("scopes list by case_id", () => {
    const db = openDb();
    const store = new SqlCipherDeadlineStore(db);

    store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "A", due_date: "2026-03-01" });
    store.create({ cabinet_id: "cab-1", case_id: "case-b", label: "B", due_date: "2026-04-01" });

    expect(store.list({ cabinet_id: "cab-1", case_id: "case-a" })).toHaveLength(1);
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-b" })).toHaveLength(1);
    db.close();
  });

  it("create : kind par défaut 'echeance', non fait ; source conservée si fournie", () => {
    const db = openDb();
    const store = new SqlCipherDeadlineStore(db);
    const d = store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "Dépôt", due_date: "2026-07-01" });
    expect(d).toMatchObject({ kind: "echeance", source_document_id: null, source_excerpt: null, done_at: null });
    const a = store.create({
      cabinet_id: "cab-1", case_id: "case-a", label: "Audience", due_date: "2026-07-02",
      kind: "audience", source_document_id: "doc-1", source_excerpt: "audience du 2 juillet",
    });
    expect(a).toMatchObject({ kind: "audience", source_document_id: "doc-1", source_excerpt: "audience du 2 juillet" });
    db.close();
  });

  it("update : modifie libellé/date/type ; done=true remplit done_at, done=false le remet à NULL ; autre cabinet → null", () => {
    const db = openDb();
    const store = new SqlCipherDeadlineStore(db);
    const d = store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "Avant", due_date: "2026-07-01" });
    const u = store.update({ id: d.id, cabinet_id: "cab-1", case_id: "case-a", label: "Après", due_date: "2026-07-09", kind: "rdv" });
    expect(u).toMatchObject({ label: "Après", due_date: "2026-07-09", kind: "rdv", done_at: null });
    const done = store.update({ id: d.id, cabinet_id: "cab-1", case_id: "case-a", done: true });
    expect(done?.done_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(done?.label).toBe("Après");
    const undone = store.update({ id: d.id, cabinet_id: "cab-1", case_id: "case-a", done: false });
    expect(undone?.done_at).toBeNull();
    expect(store.update({ id: d.id, cabinet_id: "cab-2", case_id: "case-a", label: "X" })).toBeNull();
    expect(store.update({ id: "inconnu", cabinet_id: "cab-1", case_id: "case-a", label: "X" })).toBeNull();
    db.close();
  });

  it("listRange : 3 échéances sur 2 affaires, plage d'une semaine → 2 avec référence et client ; autre cabinet exclu", () => {
    const db = openDb();
    const addCase = (id: string, cab: string, ref: string, client: string) =>
      db.prepare(
        "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES (?,?,?,?,?,'medium',1,0,'2026-01-01')",
      ).run(id, cab, ref, client, "M");
    addCase("case-a", "cab-1", "AFF-2026-0001", "Dupont");
    addCase("case-b", "cab-1", "AFF-2026-0002", "Martin");
    addCase("case-z", "cab-2", "AFF-2026-0099", "Autre");
    const store = new SqlCipherDeadlineStore(db);
    store.create({ cabinet_id: "cab-1", case_id: "case-b", label: "Plus tard", due_date: "2026-11-30" });
    store.create({ cabinet_id: "cab-1", case_id: "case-b", label: "Audience", due_date: "2026-11-18", kind: "audience" });
    store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "Conclusions", due_date: "2026-11-16" });
    store.create({ cabinet_id: "cab-2", case_id: "case-z", label: "Autre cabinet", due_date: "2026-11-17" });

    const rows = store.listRange({ cabinet_id: "cab-1", from: "2026-11-14", to: "2026-11-21" });
    expect(rows.map((r) => [r.label, r.case_reference, r.client_name, r.kind])).toEqual([
      ["Conclusions", "AFF-2026-0001", "Dupont", "echeance"],
      ["Audience", "AFF-2026-0002", "Martin", "audience"],
    ]);
    db.close();
  });

  it("listOverdue : seules les échéances non faites avant la date, toutes affaires, sans limite d'ancienneté ; autre cabinet exclu", () => {
    const db = openDb();
    const addCase = (id: string, cab: string, ref: string) =>
      db.prepare(
        "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES (?,?,?,'C','M','medium',1,0,'2026-01-01')",
      ).run(id, cab, ref);
    addCase("case-a", "cab-1", "AFF-2026-0001");
    addCase("case-z", "cab-2", "AFF-2026-0099");
    const store = new SqlCipherDeadlineStore(db);
    store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "Très ancienne", due_date: "2023-02-01" });
    store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "Hier", due_date: "2026-11-13" });
    const faite = store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "Faite", due_date: "2026-11-10" });
    store.update({ id: faite.id, cabinet_id: "cab-1", case_id: "case-a", done: true });
    store.create({ cabinet_id: "cab-1", case_id: "case-a", label: "Aujourd'hui", due_date: "2026-11-14" });
    store.create({ cabinet_id: "cab-2", case_id: "case-z", label: "Autre cabinet", due_date: "2026-11-01" });

    const rows = store.listOverdue({ cabinet_id: "cab-1", before: "2026-11-14" });
    expect(rows.map((r) => [r.label, r.case_reference])).toEqual([
      ["Très ancienne", "AFF-2026-0001"],
      ["Hier", "AFF-2026-0001"],
    ]);
    db.close();
  });

  it("listOverdue et listRange : une affaire clôturée garde ses retards et le signale (case_closed_at)", () => {
    const db = openDb();
    db.prepare(
      "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at, closed_at) VALUES ('case-c','cab-1','AFF-2026-0002','C','M','medium',1,0,'2026-01-01','2026-06-30T10:00:00.000Z')",
    ).run();
    db.prepare(
      "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES ('case-o','cab-1','AFF-2026-0003','C','M','medium',1,0,'2026-01-01')",
    ).run();
    const store = new SqlCipherDeadlineStore(db);
    store.create({ cabinet_id: "cab-1", case_id: "case-c", label: "Oubliée", due_date: "2026-05-01" });
    store.create({ cabinet_id: "cab-1", case_id: "case-o", label: "Ouverte", due_date: "2026-05-02" });
    store.create({ cabinet_id: "cab-1", case_id: "case-c", label: "À venir", due_date: "2026-12-01" });
    const overdue = store.listOverdue({ cabinet_id: "cab-1", before: "2026-11-14" });
    expect(overdue.map((r) => [r.label, r.case_closed_at])).toEqual([
      ["Oubliée", "2026-06-30T10:00:00.000Z"],
      ["Ouverte", null],
    ]);
    const range = store.listRange({ cabinet_id: "cab-1", from: "2026-11-14", to: "2026-12-31" });
    expect(range.map((r) => [r.label, r.case_closed_at])).toEqual([["À venir", "2026-06-30T10:00:00.000Z"]]);
    db.close();
  });
});

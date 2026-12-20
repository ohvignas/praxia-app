import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { SqlCipherTaskStore } from "../../src/persistence/case-task-store.js";

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "praxia-task-"));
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

describe("SqlCipherTaskStore", () => {
  it("creates a task and lists it under its case", () => {
    const db = openDb();
    const store = new SqlCipherTaskStore(db);

    const created = store.create({ cabinet_id: "cab-1", case_id: "case-a", title: "Préparer conclusions" });
    expect(created.id).toBeTruthy();
    expect(created.done).toBe(false);
    expect(created.title).toBe("Préparer conclusions");

    const list = store.list({ cabinet_id: "cab-1", case_id: "case-a" });
    expect(list).toHaveLength(1);
    expect(list[0]?.title).toBe("Préparer conclusions");
    db.close();
  });

  it("setDone toggles the done flag and returns the updated task", () => {
    const db = openDb();
    const store = new SqlCipherTaskStore(db);

    const task = store.create({ cabinet_id: "cab-1", case_id: "case-a", title: "À faire" });
    expect(task.done).toBe(false);

    const updated = store.setDone({ id: task.id, cabinet_id: "cab-1", case_id: "case-a", done: true });
    expect(updated).not.toBeNull();
    expect(updated!.done).toBe(true);

    const toggled = store.setDone({ id: task.id, cabinet_id: "cab-1", case_id: "case-a", done: false });
    expect(toggled!.done).toBe(false);
    db.close();
  });

  it("setDone returns null for an unknown id", () => {
    const db = openDb();
    const store = new SqlCipherTaskStore(db);
    const result = store.setDone({ id: "nope", cabinet_id: "cab-1", case_id: "case-a", done: true });
    expect(result).toBeNull();
    db.close();
  });

  it("delete removes the task and returns true, returns false for unknown id", () => {
    const db = openDb();
    const store = new SqlCipherTaskStore(db);

    const task = store.create({ cabinet_id: "cab-1", case_id: "case-a", title: "Effacer" });
    expect(store.delete({ id: task.id, cabinet_id: "cab-1", case_id: "case-a" })).toBe(true);
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-a" })).toHaveLength(0);
    expect(store.delete({ id: task.id, cabinet_id: "cab-1", case_id: "case-a" })).toBe(false);
    db.close();
  });

  it("cross-cabinet isolation: wrong cabinet_id cannot see or mutate", () => {
    const db = openDb();
    const store = new SqlCipherTaskStore(db);

    const task = store.create({ cabinet_id: "cab-1", case_id: "case-a", title: "Secret" });

    // cab-2 cannot list cab-1's tasks
    expect(store.list({ cabinet_id: "cab-2", case_id: "case-a" })).toHaveLength(0);

    // cab-2 cannot setDone on cab-1's task
    const setResult = store.setDone({ id: task.id, cabinet_id: "cab-2", case_id: "case-a", done: true });
    expect(setResult).toBeNull();

    // Original is untouched
    const original = store.list({ cabinet_id: "cab-1", case_id: "case-a" });
    expect(original[0]?.done).toBe(false);

    // cab-2 cannot delete cab-1's task
    expect(store.delete({ id: task.id, cabinet_id: "cab-2", case_id: "case-a" })).toBe(false);
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-a" })).toHaveLength(1);

    db.close();
  });

  it("scopes list by case_id", () => {
    const db = openDb();
    const store = new SqlCipherTaskStore(db);

    store.create({ cabinet_id: "cab-1", case_id: "case-a", title: "Task A" });
    store.create({ cabinet_id: "cab-1", case_id: "case-b", title: "Task B" });

    expect(store.list({ cabinet_id: "cab-1", case_id: "case-a" })).toHaveLength(1);
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-b" })).toHaveLength(1);
    db.close();
  });
});

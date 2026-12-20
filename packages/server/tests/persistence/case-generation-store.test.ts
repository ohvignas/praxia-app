import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { SqlCipherCaseGenerationStore } from "../../src/persistence/case-generation-store.js";

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "praxia-gen-"));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

const key = randomBytes(32);

function openDb() {
  const db = openPraxiaDb({ path: join(dataDir, "praxia.db"), key });
  for (const cab of ["cab-1", "cab-2"]) {
    db.prepare(`INSERT OR IGNORE INTO cabinet (id, name, is_seed, created_at) VALUES (?,?,0,'2026-01-01')`).run(cab, cab);
  }
  db.prepare(
    `INSERT OR IGNORE INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at)
     VALUES ('case-a','cab-1','REF-A','Client A','Affaire A','medium',1,0,'2026-01-01')`,
  ).run();
  return db;
}

const SOURCE = { n: 1, type: "document" as const, label: "lettre.txt", documentId: "doc-1", page: "p. 2", snippet: "extrait" };

describe("SqlCipherCaseGenerationStore", () => {
  it("enregistre puis relit une génération (contenu + sources) après réouverture de la base", () => {
    const db = openDb();
    new SqlCipherCaseGenerationStore(db).put({
      cabinet_id: "cab-1",
      case_id: "case-a",
      kind: "synthesis",
      content: "Synthèse du dossier.",
      sources: [SOURCE],
      generated_at: "2026-11-13T10:00:00.000Z",
    });
    db.close();

    const db2 = openDb();
    const list = new SqlCipherCaseGenerationStore(db2).list({ cabinet_id: "cab-1", case_id: "case-a" });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      kind: "synthesis",
      content: "Synthèse du dossier.",
      sources: [SOURCE],
      generated_at: "2026-11-13T10:00:00.000Z",
    });
    db2.close();
  });

  it("remplace la génération du même type (une seule ligne par affaire et par type)", () => {
    const db = openDb();
    const store = new SqlCipherCaseGenerationStore(db);
    const base = { cabinet_id: "cab-1", case_id: "case-a", kind: "conclusions" as const, sources: [] };
    store.put({ ...base, content: "v1", generated_at: "2026-11-13T10:00:00.000Z" });
    store.put({ ...base, content: "v2", generated_at: "2026-11-13T11:00:00.000Z" });
    const list = store.list({ cabinet_id: "cab-1", case_id: "case-a" });
    expect(list).toHaveLength(1);
    expect(list[0]?.content).toBe("v2");
    db.close();
  });

  it("isole les cabinets", () => {
    const db = openDb();
    const store = new SqlCipherCaseGenerationStore(db);
    store.put({ cabinet_id: "cab-1", case_id: "case-a", kind: "strengths", content: "x", sources: [], generated_at: "2026-11-13T10:00:00.000Z" });
    expect(store.list({ cabinet_id: "cab-2", case_id: "case-a" })).toEqual([]);
    db.close();
  });

  it("supprime les générations avec l'affaire", () => {
    const db = openDb();
    const store = new SqlCipherCaseGenerationStore(db);
    store.put({ cabinet_id: "cab-1", case_id: "case-a", kind: "financial", content: "x", sources: [], generated_at: "2026-11-13T10:00:00.000Z" });
    db.prepare("DELETE FROM case_file WHERE id = 'case-a'").run();
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-a" })).toEqual([]);
    db.close();
  });

  it("une base v20 existante reçoit la table à l'ouverture", () => {
    const db = openDb();
    db.exec("DROP TABLE case_generation");
    db.pragma("user_version = 20");
    db.close();
    const db2 = openDb();
    const cols = (db2.pragma("table_info(case_generation)") as Array<{ name: string }>).map((c) => c.name);
    expect(cols).toEqual(["cabinet_id", "case_id", "kind", "content", "sources", "generated_at", "updated_at"]);
    db2.close();
  });
});

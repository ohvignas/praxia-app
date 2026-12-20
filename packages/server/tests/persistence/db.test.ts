import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { deriveKey, generateSalt, PraxiaEncryptionError } from "@praxia/storage";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { SCHEMA_VERSION } from "../../src/persistence/schema.js";

function tmpPath() {
  return join(mkdtempSync(join(tmpdir(), "praxia-db-")), "praxia.db");
}

describe("openPraxiaDb", () => {
  it("applies schema and sets user_version", () => {
    const key = deriveKey("k", generateSalt());
    const db = openPraxiaDb({ path: tmpPath(), key });
    expect(db.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[];
    expect(tables.map((t) => t.name)).toEqual(expect.arrayContaining(["cabinet", "client", "case_file"]));
    db.close();
  });

  it("is idempotent across reopens (no data loss)", () => {
    const key = deriveKey("k", generateSalt());
    const path = tmpPath();
    const db1 = openPraxiaDb({ path, key });
    db1.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run("c1", "Cab", 0, "2026-05-28");
    db1.close();
    const db2 = openPraxiaDb({ path, key });
    const row = db2.prepare("SELECT name FROM cabinet WHERE id=?").get("c1") as { name: string };
    expect(row.name).toBe("Cab");
    db2.close();
  });

  it("refuses to open with the wrong key", () => {
    const path = tmpPath();
    openPraxiaDb({ path, key: deriveKey("k", generateSalt()) }).close();
    expect(() => openPraxiaDb({ path, key: deriveKey("other", generateSalt()) })).toThrow(PraxiaEncryptionError);
  });
});

describe("notification table (v13)", () => {
  it("creates the notification table with the expected columns and unique dedup index", () => {
    const dir = mkdtempSync(join(tmpdir(), "praxia-notif-"));
    try {
      const db = openPraxiaDb({ path: join(dir, "praxia.db"), key: randomBytes(32) });
      expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(13);
      const cols = (db.pragma("table_info(notification)") as Array<{ name: string }>).map((c) => c.name);
      expect(cols).toEqual(
        expect.arrayContaining([
          "id", "cabinet_id", "type", "severity", "title", "body",
          "related_entity_type", "related_entity_id", "action_url",
          "dedup_key", "read_at", "created_at",
        ]),
      );
      db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1','C1',0,'2026-01-01')").run();
      const ins = db.prepare(
        "INSERT INTO notification (id, cabinet_id, type, severity, title, body, dedup_key, created_at) VALUES (?,?,?,?,?,?,?,?)",
      );
      ins.run("n1", "cab-1", "agent_result", "info", "A", "", null, "2026-06-13T00:00:00.000Z");
      ins.run("n2", "cab-1", "agent_result", "info", "B", "", null, "2026-06-13T00:00:01.000Z");
      db.prepare("INSERT OR IGNORE INTO notification (id, cabinet_id, type, severity, title, body, dedup_key, created_at) VALUES ('n3','cab-1','echeance','info','C','','echeance:d1','2026-06-13T00:00:02.000Z')").run();
      const dup = db.prepare("INSERT OR IGNORE INTO notification (id, cabinet_id, type, severity, title, body, dedup_key, created_at) VALUES ('n4','cab-1','echeance','info','C2','','echeance:d1','2026-06-13T00:00:03.000Z')").run();
      expect(dup.changes).toBe(0);
      const count = (db.prepare("SELECT COUNT(*) AS n FROM notification").get() as { n: number }).n;
      expect(count).toBe(3);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("migration v20 (représentation de l'affaire)", () => {
  it("client_role, opposing_party, court existent sur une base v19", () => {
    const path = tmpPath();
    const key = randomBytes(32);
    const db = openPraxiaDb({ path, key });
    for (const c of ["client_role", "opposing_party", "court"]) db.exec(`ALTER TABLE case_file DROP COLUMN ${c}`);
    db.pragma("user_version = 19");
    db.close();
    const db2 = openPraxiaDb({ path, key });
    const cols = (db2.pragma("table_info(case_file)") as Array<{ name: string }>).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(["client_role", "opposing_party", "court"]));
    expect(db2.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    db2.close();
    // idempotent : une seconde ouverture ne casse pas
    openPraxiaDb({ path, key }).close();
  });
});

describe("migration v23 (avocat adverse, clôture, conflits)", () => {
  const V23 = ["opposing_counsel", "closed_at", "closure_reason", "retain_until", "conflict_checked_at", "conflict_hits"];

  it("ajoute les colonnes à une base v22 sans perdre de données, de façon idempotente", () => {
    const path = tmpPath();
    const key = randomBytes(32);
    const db = openPraxiaDb({ path, key });
    db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run("cab-1", "Cab", 0, "2026-05-28");
    db.prepare(
      "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES ('c1','cab-1','R','Client','M','medium',1,0,'2026-05-28')",
    ).run();
    for (const c of V23) db.exec(`ALTER TABLE case_file DROP COLUMN ${c}`);
    db.pragma("user_version = 22");
    db.close();
    const db2 = openPraxiaDb({ path, key });
    const cols = (db2.pragma("table_info(case_file)") as Array<{ name: string }>).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(V23));
    expect(db2.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    expect((db2.prepare("SELECT reference FROM case_file WHERE id='c1'").get() as { reference: string }).reference).toBe("R");
    db2.close();
    openPraxiaDb({ path, key }).close();
  });
});

describe("migration v24 (échéances : type, source, fait)", () => {
  it("rattrape une base v23 : échéances conservées, kind='echeance' par défaut, idempotent", () => {
    const path = tmpPath();
    const key = randomBytes(32);
    const db = openPraxiaDb({ path, key });
    db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run("cab-1", "Cab", 0, "2026-05-28");
    for (const c of ["kind", "source_document_id", "source_excerpt", "done_at"]) {
      db.exec(`ALTER TABLE case_deadline DROP COLUMN ${c}`);
    }
    db.prepare(
      "INSERT INTO case_deadline (id, cabinet_id, case_id, label, due_date, is_seed, created_at) VALUES ('d1','cab-1','c1','Dépôt des conclusions','2026-12-01',0,'2026-05-28')",
    ).run();
    db.pragma("user_version = 23");
    db.close();
    const db2 = openPraxiaDb({ path, key });
    const cols = (db2.pragma("table_info(case_deadline)") as Array<{ name: string }>).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(["kind", "source_document_id", "source_excerpt", "done_at"]));
    const row = db2.prepare("SELECT label, due_date, kind, done_at, source_document_id FROM case_deadline WHERE id='d1'").get() as Record<string, unknown>;
    expect(row).toEqual({ label: "Dépôt des conclusions", due_date: "2026-12-01", kind: "echeance", done_at: null, source_document_id: null });
    expect(db2.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    db2.close();
    openPraxiaDb({ path, key }).close();
  });
});

describe("migration v25 (notes d'entretien)", () => {
  it("rattrape une base v24 sans table case_note : données conservées, table créée, idempotent", () => {
    const path = tmpPath();
    const key = randomBytes(32);
    const db = openPraxiaDb({ path, key });
    db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run("cab-1", "Cab", 0, "2026-05-28");
    db.prepare(
      "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES ('c1','cab-1','R','Client','M','medium',1,0,'2026-05-28')",
    ).run();
    db.exec("DROP TABLE case_note");
    db.pragma("user_version = 24");
    db.close();
    const db2 = openPraxiaDb({ path, key });
    db2
      .prepare("INSERT INTO case_note (id, cabinet_id, case_id, title, body, met_at, created_at, updated_at) VALUES ('n1','cab-1','c1','T','B',NULL,'2026-11-14','2026-11-14')")
      .run();
    expect(db2.prepare("SELECT title FROM case_note WHERE id='n1'").get()).toEqual({ title: "T" });
    expect((db2.prepare("SELECT reference FROM case_file WHERE id='c1'").get() as { reference: string }).reference).toBe("R");
    expect(db2.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    db2.close();
    const db3 = openPraxiaDb({ path, key });
    expect(db3.prepare("SELECT COUNT(*) AS n FROM case_note").get()).toEqual({ n: 1 });
    db3.close();
  });

  it("rattrape une base déjà marquée v25 mais sans la table (guard exécuté à chaque ouverture)", () => {
    const path = tmpPath();
    const key = randomBytes(32);
    const db = openPraxiaDb({ path, key });
    db.exec("DROP TABLE case_note");
    db.close();
    const db2 = openPraxiaDb({ path, key });
    expect(db2.prepare("SELECT COUNT(*) AS n FROM case_note").get()).toEqual({ n: 0 });
    db2.close();
  });
});

describe("migration v26 (modèles de documents)", () => {
  it("rattrape une base v25 sans table document_template : données conservées, table créée, idempotent", () => {
    const path = tmpPath();
    const key = randomBytes(32);
    const db = openPraxiaDb({ path, key });
    db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run("cab-1", "Cab", 0, "2026-05-28");
    db.exec("DROP TABLE document_template");
    db.pragma("user_version = 25");
    db.close();
    const db2 = openPraxiaDb({ path, key });
    db2
      .prepare("INSERT INTO document_template (id, cabinet_id, name, kind, body, is_builtin, created_at, updated_at) VALUES ('t1','cab-1','N','courrier','B',0,'2026-11-14','2026-11-14')")
      .run();
    expect(db2.prepare("SELECT name FROM document_template WHERE id='t1'").get()).toEqual({ name: "N" });
    expect((db2.prepare("SELECT name FROM cabinet WHERE id='cab-1'").get() as { name: string }).name).toBe("Cab");
    expect(db2.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    db2.close();
    const db3 = openPraxiaDb({ path, key });
    expect(db3.prepare("SELECT COUNT(*) AS n FROM document_template").get()).toEqual({ n: 1 });
    db3.close();
  });

  it("rattrape une base déjà marquée v26 mais sans la table (guard exécuté à chaque ouverture)", () => {
    const path = tmpPath();
    const key = randomBytes(32);
    const db = openPraxiaDb({ path, key });
    db.exec("DROP TABLE document_template");
    db.close();
    const db2 = openPraxiaDb({ path, key });
    expect(db2.prepare("SELECT COUNT(*) AS n FROM document_template").get()).toEqual({ n: 0 });
    db2.close();
  });
});

describe("migration v27 (temps passé et convention d'honoraires)", () => {
  it("rattrape une base v26 sans les tables : données conservées, tables créées, idempotent", () => {
    const path = tmpPath();
    const key = randomBytes(32);
    const db = openPraxiaDb({ path, key });
    db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run("cab-1", "Cab", 0, "2026-05-28");
    db.prepare(
      "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES ('c1','cab-1','R','Client','M','medium',1,0,'2026-05-28')",
    ).run();
    db.exec("DROP TABLE time_entry");
    db.exec("DROP TABLE fee_agreement");
    db.pragma("user_version = 26");
    db.close();
    const db2 = openPraxiaDb({ path, key });
    db2
      .prepare("INSERT INTO time_entry (id, cabinet_id, case_id, work_date, minutes, description, billable, created_at) VALUES ('t1','cab-1','c1','2026-11-14',30,'D',1,'2026-11-14')")
      .run();
    db2
      .prepare("INSERT INTO fee_agreement (case_id, cabinet_id, mode, updated_at) VALUES ('c1','cab-1','horaire','2026-11-14')")
      .run();
    expect(db2.prepare("SELECT minutes FROM time_entry WHERE id='t1'").get()).toEqual({ minutes: 30 });
    expect((db2.prepare("SELECT reference FROM case_file WHERE id='c1'").get() as { reference: string }).reference).toBe("R");
    expect(db2.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    db2.close();
    const db3 = openPraxiaDb({ path, key });
    expect(db3.prepare("SELECT COUNT(*) AS n FROM time_entry").get()).toEqual({ n: 1 });
    expect(db3.prepare("SELECT COUNT(*) AS n FROM fee_agreement").get()).toEqual({ n: 1 });
    db3.close();
  });

  it("rattrape une base déjà marquée v27 mais sans les tables (guard exécuté à chaque ouverture)", () => {
    const path = tmpPath();
    const key = randomBytes(32);
    const db = openPraxiaDb({ path, key });
    db.exec("DROP TABLE time_entry");
    db.exec("DROP TABLE fee_agreement");
    db.close();
    const db2 = openPraxiaDb({ path, key });
    expect(db2.prepare("SELECT COUNT(*) AS n FROM time_entry").get()).toEqual({ n: 0 });
    expect(db2.prepare("SELECT COUNT(*) AS n FROM fee_agreement").get()).toEqual({ n: 0 });
    db2.close();
  });
});

describe("migration v28 (identification du client)", () => {
  const V28 = [
    "kyc_id_type",
    "kyc_id_reference",
    "kyc_verified_at",
    "kyc_verified_by",
    "kyc_beneficial_owner",
    "kyc_risk",
    "kyc_notes",
  ];

  it("ajoute les colonnes à une base v27 sans perdre de données, de façon idempotente", () => {
    const path = tmpPath();
    const key = randomBytes(32);
    const db = openPraxiaDb({ path, key });
    db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run("cab-1", "Cab", 0, "2026-11-14");
    db.prepare("INSERT INTO client (id, cabinet_id, name, is_seed, created_at) VALUES ('cl1','cab-1','Martin, Claire',0,'2026-11-14')").run();
    for (const c of V28) db.exec(`ALTER TABLE client DROP COLUMN ${c}`);
    db.pragma("user_version = 27");
    db.close();
    const db2 = openPraxiaDb({ path, key });
    const cols = (db2.pragma("table_info(client)") as Array<{ name: string }>).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(V28));
    expect(db2.prepare("SELECT name, kyc_risk FROM client WHERE id='cl1'").get()).toEqual({
      name: "Martin, Claire",
      kyc_risk: null,
    });
    expect(db2.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    db2.close();
    openPraxiaDb({ path, key }).close();
  });

  it("rattrape une base déjà marquée v28 mais sans les colonnes (guard exécuté à chaque ouverture)", () => {
    const path = tmpPath();
    const key = randomBytes(32);
    const db = openPraxiaDb({ path, key });
    for (const c of V28) db.exec(`ALTER TABLE client DROP COLUMN ${c}`);
    db.close();
    const db2 = openPraxiaDb({ path, key });
    const cols = (db2.pragma("table_info(client)") as Array<{ name: string }>).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(V28));
    db2.close();
  });
});

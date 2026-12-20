import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { SqlCipherCaseStore } from "../../src/persistence/case-store.js";
import { SqlCipherTimeEntryStore } from "../../src/persistence/time-entry-store.js";
import { SqlCipherFeeAgreementStore } from "../../src/persistence/fee-agreement-store.js";

let dataDir: string;
const key = randomBytes(32);

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "praxia-fees-"));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

function openDb() {
  const db = openPraxiaDb({ path: join(dataDir, "praxia.db"), key });
  for (const cab of ["cab-1", "cab-2"]) {
    db.prepare("INSERT OR IGNORE INTO cabinet (id, name, is_seed, created_at) VALUES (?,?,0,'2026-01-01')").run(cab, cab);
  }
  for (const [id, cab] of [["case-a", "cab-1"], ["case-b", "cab-1"], ["case-x", "cab-2"]] as const) {
    db.prepare(
      `INSERT OR IGNORE INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at)
       VALUES (?,?,?,'Client','Affaire','medium',1,0,'2026-01-01')`,
    ).run(id, cab, `REF-${id}`);
  }
  return db;
}

describe("SqlCipherTimeEntryStore", () => {
  it("crée, liste (jour récent d'abord) et supprime une saisie", () => {
    const store = new SqlCipherTimeEntryStore(openDb());
    const a = store.create({ cabinet_id: "cab-1", case_id: "case-a", work_date: "2026-11-10", minutes: 30, description: "Appel", billable: true });
    const b = store.create({ cabinet_id: "cab-1", case_id: "case-a", work_date: "2026-11-12", minutes: 45, description: "", billable: false });
    expect(a).toMatchObject({ work_date: "2026-11-10", minutes: 30, description: "Appel", billable: true, case_id: "case-a" });
    expect(b.billable).toBe(false);
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-a" }).map((e) => e.id)).toEqual([b.id, a.id]);
    expect(store.delete({ id: a.id, cabinet_id: "cab-1", case_id: "case-a" })).toBe(true);
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-a" })).toHaveLength(1);
  });

  it("la base refuse une durée hors 1..1440", () => {
    const store = new SqlCipherTimeEntryStore(openDb());
    for (const minutes of [0, 1441, -5]) {
      expect(() =>
        store.create({ cabinet_id: "cab-1", case_id: "case-a", work_date: "2026-11-10", minutes, description: "", billable: true }),
      ).toThrow();
    }
  });

  it("isolation : une autre affaire ou un autre cabinet ne voit ni ne supprime la saisie", () => {
    const store = new SqlCipherTimeEntryStore(openDb());
    const e = store.create({ cabinet_id: "cab-1", case_id: "case-a", work_date: "2026-11-10", minutes: 10, description: "Secret", billable: true });
    expect(store.list({ cabinet_id: "cab-2", case_id: "case-a" })).toEqual([]);
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-b" })).toEqual([]);
    expect(store.delete({ id: e.id, cabinet_id: "cab-2", case_id: "case-a" })).toBe(false);
    expect(store.delete({ id: e.id, cabinet_id: "cab-1", case_id: "case-b" })).toBe(false);
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-a" })[0]?.description).toBe("Secret");
  });

  it("suppression de l'affaire → saisies et convention supprimées (FK ON DELETE CASCADE active)", async () => {
    const db = openDb();
    const entries = new SqlCipherTimeEntryStore(db);
    const fees = new SqlCipherFeeAgreementStore(db);
    for (const c of ["case-a", "case-b"]) {
      entries.create({ cabinet_id: "cab-1", case_id: c, work_date: "2026-11-10", minutes: 10, description: "", billable: true });
      fees.upsert({ cabinet_id: "cab-1", case_id: c, mode: "horaire", hourly_rate_cents: 15000 });
    }
    expect(await new SqlCipherCaseStore(db).delete({ id: "case-a", cabinet_id: "cab-1" })).toBe(true);
    expect(db.prepare("SELECT COUNT(*) AS n FROM time_entry WHERE case_id = 'case-a'").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM fee_agreement WHERE case_id = 'case-a'").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM time_entry WHERE case_id = 'case-b'").get()).toEqual({ n: 1 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM fee_agreement WHERE case_id = 'case-b'").get()).toEqual({ n: 1 });
  });
});

describe("SqlCipherFeeAgreementStore", () => {
  it("get → null sans convention ; upsert crée puis remplace (une seule ligne par affaire)", () => {
    const store = new SqlCipherFeeAgreementStore(openDb());
    expect(store.get({ cabinet_id: "cab-1", case_id: "case-a" })).toBeNull();
    const first = store.upsert({
      cabinet_id: "cab-1", case_id: "case-a", mode: "mixte",
      hourly_rate_cents: 15000, flat_fee_cents: 50000, success_fee_pct: 10, vat_rate_pct: 20, signed_at: "2026-11-01", notes: "Acompte reçu",
    });
    expect(first).toMatchObject({ mode: "mixte", hourly_rate_cents: 15000, flat_fee_cents: 50000, success_fee_pct: 10, vat_rate_pct: 20, signed_at: "2026-11-01", notes: "Acompte reçu" });
    const second = store.upsert({ cabinet_id: "cab-1", case_id: "case-a", mode: "forfait", flat_fee_cents: 120000 });
    expect(second).toMatchObject({ mode: "forfait", flat_fee_cents: 120000, hourly_rate_cents: null, success_fee_pct: null, notes: null });
    expect(store.get({ cabinet_id: "cab-1", case_id: "case-a" })).toEqual(second);
  });

  it("isolation par cabinet ; mode inconnu refusé par la base", () => {
    const store = new SqlCipherFeeAgreementStore(openDb());
    store.upsert({ cabinet_id: "cab-1", case_id: "case-a", mode: "horaire", hourly_rate_cents: 100 });
    expect(store.get({ cabinet_id: "cab-2", case_id: "case-a" })).toBeNull();
    expect(() => store.upsert({ cabinet_id: "cab-1", case_id: "case-b", mode: "gratuit" as never })).toThrow();
  });
});

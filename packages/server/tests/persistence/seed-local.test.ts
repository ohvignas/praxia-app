import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { SqlCipherCaseStore } from "../../src/persistence/case-store.js";
import { ClientStore } from "../../src/persistence/client-store.js";
import { seedLocal, resetSeed, SEED_CABINET_ID } from "../../scripts/seed-local.js";

let dataDir: string;
function open() {
  return openPraxiaDb({ path: join(dataDir, "praxia.db"), key: randomBytes(32) });
}

beforeEach(() => {
  // Demo cases/clients are now opt-in (base starts empty otherwise).
  process.env.PRAXIA_SEED_DEMO = "1";
  dataDir = mkdtempSync(join(tmpdir(), "praxia-seed-"));
});
afterEach(() => {
  delete process.env.PRAXIA_SEED_DEMO;
  rmSync(dataDir, { recursive: true, force: true });
});

describe("seedLocal", () => {
  it("inserts real cases + clients readable through the real stores", async () => {
    const db = open();
    const r = seedLocal(db);
    expect(r.cabinetId).toBe(SEED_CABINET_ID);
    expect(r.cases).toBeGreaterThanOrEqual(6);
    expect(r.clients).toBeGreaterThanOrEqual(3);

    const cases = new SqlCipherCaseStore(db);
    const list = await cases.list({ limit: 50, cabinet_id: SEED_CABINET_ID, user_id: 42, isAdmin: true });
    expect(list.data.length).toBeGreaterThanOrEqual(6);
    expect(list.data[0]?.reference).toMatch(/^\d{4}\/\d{4}$/);

    const clients = new ClientStore(db).list({ cabinet_id: SEED_CABINET_ID });
    expect(clients.length).toBeGreaterThanOrEqual(3);
    db.close();
  });

  it("is idempotent (second run does not duplicate)", () => {
    const db = open();
    const first = seedLocal(db);
    const second = seedLocal(db);
    expect(second.cases).toBe(first.cases);
    expect(second.clients).toBe(first.clients);
    const n = db.prepare("SELECT COUNT(*) AS n FROM case_file").get() as { n: number };
    expect(n.n).toBe(first.cases);
    db.close();
  });

  it("marks all seed rows is_seed = 1", () => {
    const db = open();
    seedLocal(db);
    const cases = db.prepare("SELECT COUNT(*) AS n FROM case_file WHERE is_seed = 1").get() as { n: number };
    const all = db.prepare("SELECT COUNT(*) AS n FROM case_file").get() as { n: number };
    expect(cases.n).toBe(all.n);
    db.close();
  });

  it("resetSeed removes all seed rows", () => {
    const db = open();
    seedLocal(db);
    resetSeed(db);
    const cases = db.prepare("SELECT COUNT(*) AS n FROM case_file").get() as { n: number };
    const clients = db.prepare("SELECT COUNT(*) AS n FROM client").get() as { n: number };
    const cabinet = db.prepare("SELECT COUNT(*) AS n FROM cabinet").get() as { n: number };
    expect(cases.n).toBe(0);
    expect(clients.n).toBe(0);
    expect(cabinet.n).toBe(0);
    db.close();
  });
});

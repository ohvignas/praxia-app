import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { MemberStore } from "../../src/persistence/member-store.js";
import { CabinetStore } from "../../src/persistence/cabinet-store.js";

let dataDir: string;
function openDb() {
  return openPraxiaDb({ path: join(dataDir, "praxia.db"), key: randomBytes(32) });
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "praxia-member-"));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe("MemberStore", () => {
  it("creates a member and lists it under its cabinet", () => {
    const db = openDb();
    new CabinetStore(db).create({ id: "cab-1", name: "Cab", jurisdiction_id: "FR" });
    const store = new MemberStore(db);

    const created = store.create({
      cabinet_id: "cab-1",
      name: "Hélène Dupont",
      email: "helene@cabinet.fr",
      role: "admin",
      seat_status: "active",
    });
    expect(created.id).toBeTruthy();
    expect(created.seat_status).toBe("active");

    const list = store.list({ cabinet_id: "cab-1" });
    expect(list).toHaveLength(1);
    expect(list[0]?.name).toBe("Hélène Dupont");
    expect(list[0]?.role).toBe("admin");
    db.close();
  });

  it("defaults seat_status to 'invited'", () => {
    const db = openDb();
    new CabinetStore(db).create({ id: "cab-1", name: "Cab", jurisdiction_id: "FR" });
    const store = new MemberStore(db);
    const m = store.create({ cabinet_id: "cab-1", name: "X", email: "x@y.fr", role: "lawyer" });
    expect(m.seat_status).toBe("invited");
    db.close();
  });

  it("scopes the list by cabinet", () => {
    const db = openDb();
    const cab = new CabinetStore(db);
    cab.create({ id: "cab-1", name: "A", jurisdiction_id: "FR" });
    cab.create({ id: "cab-2", name: "B", jurisdiction_id: "FR" });
    const store = new MemberStore(db);
    store.create({ cabinet_id: "cab-1", name: "In", email: "in@y.fr", role: "lawyer" });
    store.create({ cabinet_id: "cab-2", name: "Out", email: "out@y.fr", role: "lawyer" });
    expect(store.list({ cabinet_id: "cab-1" })).toHaveLength(1);
    db.close();
  });
});

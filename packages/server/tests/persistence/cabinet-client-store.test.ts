import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deriveKey, generateSalt } from "@praxia/storage";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { CabinetStore } from "../../src/persistence/cabinet-store.js";
import { ClientStore } from "../../src/persistence/client-store.js";

function db() {
  const key = deriveKey("k", generateSalt());
  return openPraxiaDb({ path: join(mkdtempSync(join(tmpdir(), "praxia-cc-")), "praxia.db"), key });
}

describe("CabinetStore", () => {
  it("bootstraps a cabinet and reads it back", () => {
    const cabinets = new CabinetStore(db());
    const cab = cabinets.create({ name: "Cabinet Test", jurisdiction_id: "FR" });
    expect(cab.id).toBeTruthy();
    expect(cabinets.get(cab.id)?.name).toBe("Cabinet Test");
  });
});

describe("ClientStore", () => {
  it("creates a reusable client scoped to a cabinet and lists it", () => {
    const conn = db();
    const cab = new CabinetStore(conn).create({ name: "Cab", jurisdiction_id: null });
    const clients = new ClientStore(conn);
    clients.create({ cabinet_id: cab.id, name: "SAS Exemple", contact: "contact@exemple.fr" });
    expect(clients.list({ cabinet_id: cab.id }).map((x) => x.name)).toContain("SAS Exemple");
  });

  it("does not leak clients across cabinets", () => {
    const conn = db();
    const cabinets = new CabinetStore(conn);
    const a = cabinets.create({ name: "A", jurisdiction_id: null });
    const b = cabinets.create({ name: "B", jurisdiction_id: null });
    const clients = new ClientStore(conn);
    clients.create({ cabinet_id: a.id, name: "Client A", contact: null });
    expect(clients.list({ cabinet_id: b.id })).toHaveLength(0);
  });
});

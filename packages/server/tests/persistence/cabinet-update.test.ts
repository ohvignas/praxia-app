import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deriveKey, generateSalt } from "@praxia/storage";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { CabinetStore } from "../../src/persistence/cabinet-store.js";

function db() {
  const key = deriveKey("k", generateSalt());
  return openPraxiaDb({ path: join(mkdtempSync(join(tmpdir(), "praxia-cab-upd-")), "praxia.db"), key });
}

describe("CabinetStore.update", () => {
  it("updates name and jurisdiction and returns the new row", () => {
    const cabinets = new CabinetStore(db());
    const cab = cabinets.create({ name: "Ancien", jurisdiction_id: null });
    const updated = cabinets.update({ id: cab.id, name: "Cabinet Dupont", jurisdiction_id: "FR" });
    expect(updated?.name).toBe("Cabinet Dupont");
    expect(updated?.jurisdiction_id).toBe("FR");
    expect(cabinets.get(cab.id)?.name).toBe("Cabinet Dupont");
  });

  it("returns null when the cabinet does not exist", () => {
    const cabinets = new CabinetStore(db());
    expect(cabinets.update({ id: "missing", name: "X", jurisdiction_id: null })).toBeNull();
  });
});

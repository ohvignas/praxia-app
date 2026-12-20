import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { MessageStore } from "../../src/persistence/message-store.js";
import { CabinetStore } from "../../src/persistence/cabinet-store.js";

let dataDir: string;
function openDb() {
  return openPraxiaDb({ path: join(dataDir, "praxia.db"), key: randomBytes(32) });
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "praxia-msg-"));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe("MessageStore", () => {
  it("creates a message and lists it newest-first under its cabinet", () => {
    const db = openDb();
    new CabinetStore(db).create({ id: "cab-1", name: "Cab", jurisdiction_id: "FR" });
    const store = new MessageStore(db);

    const m = store.create({ cabinet_id: "cab-1", author_name: "Hélène", body: "Première note" });
    expect(m.id).toBeTruthy();
    expect(m.read).toBe(false);

    const list = store.list({ cabinet_id: "cab-1" });
    expect(list).toHaveLength(1);
    expect(list[0]?.body).toBe("Première note");
    expect(list[0]?.author_name).toBe("Hélène");
    db.close();
  });

  it("scopes the list by cabinet", () => {
    const db = openDb();
    const cab = new CabinetStore(db);
    cab.create({ id: "cab-1", name: "A", jurisdiction_id: "FR" });
    cab.create({ id: "cab-2", name: "B", jurisdiction_id: "FR" });
    const store = new MessageStore(db);
    store.create({ cabinet_id: "cab-1", author_name: "X", body: "in" });
    store.create({ cabinet_id: "cab-2", author_name: "Y", body: "out" });
    expect(store.list({ cabinet_id: "cab-1" })).toHaveLength(1);
    db.close();
  });
});

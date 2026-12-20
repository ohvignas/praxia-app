import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { CabinetStore } from "../../src/persistence/cabinet-store.js";
import { RunStore } from "../../src/persistence/run-store.js";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "praxia-run-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("RunStore", () => {
  it("creates a run, appends steps, finishes, lists newest first", () => {
    const db = openPraxiaDb({ path: join(dir, "praxia.db"), key: randomBytes(32) });
    new CabinetStore(db).create({ id: "cab-1", name: "Cab", jurisdiction_id: "FR" });
    const store = new RunStore(db);
    const run = store.createRun({ cabinet_id: "cab-1", agent_id: "ag-1" });
    expect(run.status).toBe("running");
    store.addStep({ run_id: run.id, node_id: "n1", node_label: "Trigger", status: "done", output: "{}", ordinal: 0 });
    store.finishRun({ id: run.id, cabinet_id: "cab-1", status: "success" });
    const list = store.list({ cabinet_id: "cab-1", agent_id: "ag-1" });
    expect(list).toHaveLength(1);
    expect(list[0]?.status).toBe("success");
    expect(list[0]?.steps).toHaveLength(1);
    db.close();
  });
});

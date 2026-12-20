import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { AgentStore } from "../../src/persistence/agent-store.js";
import { CabinetStore } from "../../src/persistence/cabinet-store.js";

let dataDir: string;
function openDb() {
  return openPraxiaDb({ path: join(dataDir, "praxia.db"), key: randomBytes(32) });
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "praxia-agent-"));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe("AgentStore", () => {
  it("creates, gets and lists an agent under its cabinet", () => {
    const db = openDb();
    new CabinetStore(db).create({ id: "cab-1", name: "Cab", jurisdiction_id: "FR" });
    const store = new AgentStore(db);

    const a = store.create({
      cabinet_id: "cab-1",
      name: "Sentinelle",
      description: "Veille jurisprudentielle",
      system_prompt: "Tu surveilles la jurisprudence.",
    });
    expect(a.id).toBeTruthy();
    expect(a.model).toBe("praxia-local");

    expect(store.get({ id: a.id, cabinet_id: "cab-1" })?.name).toBe("Sentinelle");
    expect(store.list({ cabinet_id: "cab-1" })).toHaveLength(1);
    db.close();
  });

  it("updates an agent's prompt", () => {
    const db = openDb();
    new CabinetStore(db).create({ id: "cab-1", name: "Cab", jurisdiction_id: "FR" });
    const store = new AgentStore(db);
    const a = store.create({ cabinet_id: "cab-1", name: "A", description: "d", system_prompt: "old" });

    const updated = store.update({
      id: a.id,
      cabinet_id: "cab-1",
      name: "A2",
      description: "d2",
      system_prompt: "new",
      model: "praxia-local",
    });
    expect(updated?.name).toBe("A2");
    expect(updated?.system_prompt).toBe("new");
    db.close();
  });

  it("returns null when updating a non-existent agent", () => {
    const db = openDb();
    new CabinetStore(db).create({ id: "cab-1", name: "Cab", jurisdiction_id: "FR" });
    const store = new AgentStore(db);
    const r = store.update({ id: "nope", cabinet_id: "cab-1", name: "x", description: "x", system_prompt: "x", model: "praxia-local" });
    expect(r).toBeNull();
    db.close();
  });

  it("stamps updated_at on update and bumps published_version on publish", () => {
    const db = openDb();
    new CabinetStore(db).create({ id: "cab-1", name: "Cab", jurisdiction_id: "FR" });
    const store = new AgentStore(db);
    const a = store.create({ cabinet_id: "cab-1", name: "S", description: "d", system_prompt: "p" });
    expect(a.published_version).toBe(0);
    expect(a.updated_at).toBeNull();

    const up = store.update({ id: a.id, cabinet_id: "cab-1", name: "S", description: "d", system_prompt: "p", model: "praxia-local", status: "active" });
    expect(up?.updated_at).toBeTruthy();
    expect(up?.published_version).toBe(1);

    const up2 = store.update({ id: a.id, cabinet_id: "cab-1", name: "S2", description: "d", system_prompt: "p", model: "praxia-local", status: "active" });
    expect(up2?.published_version).toBe(2);

    const draftSave = store.update({ id: a.id, cabinet_id: "cab-1", name: "S3", description: "d", system_prompt: "p", model: "praxia-local", status: "draft" });
    expect(draftSave?.published_version).toBe(2);
    db.close();
  });

  it("persists and parses an agent graph + status", () => {
    const db = openDb();
    new CabinetStore(db).create({ id: "cab-1", name: "Cab", jurisdiction_id: "FR" });
    const store = new AgentStore(db);

    const a = store.create({ cabinet_id: "cab-1", name: "S", description: "d", system_prompt: "p" });
    expect(a.graph).toEqual({ nodes: [], edges: [] });
    expect(a.status).toBe("draft");

    const graph = {
      nodes: [{ id: "n1", kind: "trigger" as const, type: "cron", position: { x: 10, y: 20 }, data: { label: "Vendredi 7h" } }],
      edges: [],
    };
    const up = store.update({
      id: a.id, cabinet_id: "cab-1", name: "S", description: "d",
      system_prompt: "p", model: "praxia-local", graph, status: "active",
    });
    expect(up?.graph.nodes[0]?.type).toBe("cron");
    expect(up?.status).toBe("active");
    expect(store.get({ id: a.id, cabinet_id: "cab-1" })?.graph.nodes).toHaveLength(1);
    db.close();
  });
});

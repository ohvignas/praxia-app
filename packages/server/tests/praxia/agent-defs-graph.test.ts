import { describe, it, expect } from "vitest";
import { AgentGraphSchema, AgentDefUpdateRequest } from "../../src/api/v1/praxia/agent-defs/types.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { AgentStore } from "../../src/persistence/agent-store.js";
import { CabinetStore } from "../../src/persistence/cabinet-store.js";
import { handleUpdateAgentDef } from "../../src/api/v1/praxia/agent-defs/handlers.js";
import type { PraxiaHandlerContext } from "../../src/api/v1/praxia/context.js";

describe("agent graph schemas", () => {
  it("parses a valid graph", () => {
    const r = AgentGraphSchema.safeParse({
      nodes: [{ id: "n1", kind: "agent", type: "agent", position: { x: 0, y: 0 }, data: {} }],
      edges: [],
    });
    expect(r.success).toBe(true);
  });

  it("rejects an unknown node kind", () => {
    const r = AgentGraphSchema.safeParse({ nodes: [{ id: "n1", kind: "wat", type: "x", position: { x: 0, y: 0 }, data: {} }], edges: [] });
    expect(r.success).toBe(false);
  });

  it("accepts an update request with graph + status", () => {
    const r = AgentDefUpdateRequest.safeParse({
      name: "S", description: "", system_prompt: "p", model: "praxia-local",
      graph: { nodes: [], edges: [] }, status: "active",
    });
    expect(r.success).toBe(true);
  });
});

describe("handleUpdateAgentDef graph persistence", () => {
  it("persists graph + status through the handler", async () => {
    const dir = mkdtempSync(join(tmpdir(), "praxia-h-"));
    try {
      const db = openPraxiaDb({ path: join(dir, "praxia.db"), key: randomBytes(32) });
      new CabinetStore(db).create({ id: "cab-1", name: "Cab", jurisdiction_id: "FR" });
      const store = new AgentStore(db);
      const a = store.create({ cabinet_id: "cab-1", name: "S", description: "d", system_prompt: "p" });

      const ctx = {
        auth: { verifyBearer: (t: string | null) => Promise.resolve(t === "ok" ? { userId: 1, cabinetId: "cab-1", isAdmin: true } : null) },
        agentDefs: store,
      } as unknown as PraxiaHandlerContext;

      const graph = { nodes: [{ id: "n1", kind: "trigger", type: "cron", position: { x: 0, y: 0 }, data: {} }], edges: [] };
      const res = await handleUpdateAgentDef(a.id, { name: "S", description: "d", system_prompt: "p", model: "praxia-local", graph, status: "active" }, "ok", ctx);

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.body.graph.nodes).toHaveLength(1);
        expect(res.body.status).toBe("active");
      }
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { handleListAgents, handleRunAgent, handleTestAgent } from "../../src/api/v1/praxia/agents/handlers.js";
import type { PraxiaHandlerContext } from "../../src/api/v1/praxia/context.js";
import { makeProductionPraxiaContext } from "../../src/context/production-context.js";
import { DEFAULT_CABINET_ID } from "../../src/persistence/schema.js";
import { makePraxiaCtx, SAMPLE_AGENT } from "./_fixtures.js";

describe("handleListAgents", () => {
  it("retourne la liste agents", async () => {
    const r = await handleListAgents("valid-token", makePraxiaCtx());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body.data).toHaveLength(1);
      expect(r.body.data[0]?.slug).toBe("redacteur");
    }
  });

  it("liste les AgentDef du store via le contexte prod", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "praxia-agents-list-"));
    try {
      const ctx = makeProductionPraxiaContext({
        env: { PRAXIA_DATA_DIR: dataDir, PRAXIA_DB_KEY: "ab".repeat(32) },
      });
      ctx.agentDefs!.create({
        cabinet_id: DEFAULT_CABINET_ID,
        name: "Rédacteur",
        description: "",
        system_prompt: "",
        status: "active",
      });
      const r = await handleListAgents("ok", {
        ...ctx,
        auth: {
          verifyBearer: (t: string | null) =>
            Promise.resolve(t === "ok" ? { userId: 7, cabinetId: DEFAULT_CABINET_ID, isAdmin: true } : null),
        },
      });
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.body.data.length).toBeGreaterThanOrEqual(1);
        const redacteur = r.body.data.find((a) => a.name === "Rédacteur");
        expect(redacteur).toBeDefined();
        expect(redacteur?.active).toBe(true);
        expect(redacteur?.slug).toBe(redacteur?.id);
      }
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

describe("handleRunAgent", () => {
  it("201 + run_id", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleRunAgent(SAMPLE_AGENT.id, { input: "rédige une mise en demeure" }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.status).toBe(201);
      expect(r.body.run_id).toBe("run-1");
    }
    expect(ctx.audit.log).toHaveBeenCalledOnce();
  });

  it("400 si input manquant", async () => {
    const r = await handleRunAgent(SAMPLE_AGENT.id, {}, "valid-token", makePraxiaCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("400 si agent id mal formé", async () => {
    const r = await handleRunAgent("zz", { input: "go" }, "valid-token", makePraxiaCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("500 si startRun throw", async () => {
    const ctx = makePraxiaCtx();
    ctx.agents.startRun.mockRejectedValueOnce(new Error("scheduler down"));
    const r = await handleRunAgent(SAMPLE_AGENT.id, { input: "go" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(500);
  });
});

describe("handleTestAgent", () => {
  it("handleTestAgent streams node events and a final run-done", async () => {
    // ctx avec agentDefs.get renvoyant un graphe trivial trigger->notification + runs in-memory
    const graph = { nodes: [
      { id: "t", kind: "trigger", type: "cron", position: {x:0,y:0}, data: { label: "Cron", config: {} } },
      { id: "o", kind: "output", type: "notification", position: {x:0,y:0}, data: { label: "Notif", config: { message: "ok" } } },
    ], edges: [{ id: "e", source: "t", target: "o" }] };
    const steps: string[] = [];
    const ctx = {
      auth: { verifyBearer: (t: string | null) => Promise.resolve(t === "ok" ? { userId: 1, cabinetId: "cab-1", isAdmin: true } : null) },
      agentDefs: { get: () => ({ id: "ag-1", cabinet_id: "cab-1", name: "A", description: "", system_prompt: "p", model: "praxia-local", graph, status: "active", updated_at: null, published_version: 1, created_at: "x" }) },
      runs: { createRun: () => ({ id: "r1", cabinet_id: "cab-1", agent_id: "ag-1", status: "running", started_at: "x", finished_at: null, error: null }), addStep: () => {}, finishRun: () => {}, list: () => [] },
      llm: { chat: () => Promise.resolve({ message: { content: "" } }) },
    } as never;
    const out = await handleTestAgent("ag-1", "ok", ctx);
    expect(out.ok).toBe(true);
    if (out.ok && out.stream) { for await (const chunk of out.stream) steps.push(chunk); }
    const joined = steps.join("");
    expect(joined).toContain("node-start");
    expect(joined).toContain("run-done");
  });

  it("uses the provided draft graph override for test runs", async () => {
    const storedGraph = { nodes: [], edges: [] };
    const draftGraph = {
      nodes: [
        { id: "t", kind: "trigger", type: "cron", position: { x: 0, y: 0 }, data: { label: "Draft cron", config: {} } },
        { id: "o", kind: "output", type: "notification", position: { x: 0, y: 0 }, data: { label: "Draft notif", config: { message: "ok" } } },
      ],
      edges: [{ id: "e", source: "t", target: "o" }],
    };
    const chunks: string[] = [];
    const ctx = {
      auth: { verifyBearer: (t: string | null) => Promise.resolve(t === "ok" ? { userId: 1, cabinetId: "cab-1", isAdmin: true } : null) },
      agentDefs: { get: () => ({ id: "ag-1", cabinet_id: "cab-1", name: "A", description: "", system_prompt: "p", model: "praxia-local", graph: storedGraph, status: "active", updated_at: null, published_version: 1, created_at: "x" }) },
      runs: { createRun: () => ({ id: "r1", cabinet_id: "cab-1", agent_id: "ag-1", status: "running", started_at: "x", finished_at: null, error: null }), addStep: () => {}, finishRun: () => {}, list: () => [] },
      llm: { chat: () => Promise.resolve({ message: { content: "" } }) },
    } as unknown as PraxiaHandlerContext;

    const out = await handleTestAgent("ag-1", "ok", ctx, { graph: draftGraph });
    expect(out.ok).toBe(true);
    if (out.ok && out.stream) for await (const chunk of out.stream) chunks.push(chunk);

    const joined = chunks.join("");
    expect(joined).toContain("Draft cron");
    expect(joined).toContain("Draft notif");
    expect(joined).not.toContain("Aucun module configuré");
  });

  it("rejects an invalid draft graph override", async () => {
    const ctx = {
      auth: { verifyBearer: (t: string | null) => Promise.resolve(t === "ok" ? { userId: 1, cabinetId: "cab-1", isAdmin: true } : null) },
      agentDefs: { get: () => ({ id: "ag-1", cabinet_id: "cab-1", name: "A", description: "", system_prompt: "p", model: "praxia-local", graph: { nodes: [], edges: [] }, status: "active", updated_at: null, published_version: 1, created_at: "x" }) },
    } as unknown as PraxiaHandlerContext;

    const out = await handleTestAgent("ag-1", "ok", ctx, { graph: { nodes: [{ id: "" }], edges: [] } });

    expect(out.ok).toBe(false);
    expect(out.status).toBe(400);
  });
});

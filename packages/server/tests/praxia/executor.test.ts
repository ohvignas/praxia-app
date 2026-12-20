import { describe, it, expect } from "vitest";
import { runGraph, ancestorSubgraph } from "../../src/api/v1/praxia/agents/executor.js";
import type { NodeRuntime } from "../../src/api/v1/praxia/agents/node-runtime.js";

const graph = {
  nodes: [
    { id: "t", kind: "trigger", type: "cron", position: { x: 0, y: 0 }, data: { label: "Cron" } },
    { id: "a", kind: "agent", type: "agent", position: { x: 0, y: 0 }, data: { label: "Agent", config: {} } },
    { id: "o", kind: "output", type: "notification", position: { x: 0, y: 0 }, data: { label: "Notif", config: { message: "hi" } } },
  ],
  edges: [{ id: "e1", source: "t", target: "a" }, { id: "e2", source: "a", target: "o" }],
};

const fakeRuntime: Record<string, NodeRuntime> = {
  cron: { run: (_n, _i) => Promise.resolve({ ok: true, output: { fired: true } }) },
  agent: { run: (_n, inputs) => Promise.resolve({ ok: true, output: { echoed: inputs } }) },
  notification: { run: () => Promise.resolve({ ok: false, error: "boom" }) },
};

describe("runGraph", () => {
  it("returns an error for an empty graph instead of a false success", async () => {
    const events: string[] = [];

    const result = await runGraph(
      { nodes: [], edges: [] },
      { runtime: {}, onEvent: (e) => events.push(`${e.type}:${"label" in e ? e.label : e.status}`) },
    );

    expect(result.status).toBe("error");
    expect(events).toEqual(["node-error:Graphe", "run-done:error"]);
  });

  it("runs nodes in topological order, streams events, captures node error", async () => {
    const events: string[] = [];
    const result = await runGraph(graph, { runtime: fakeRuntime, onEvent: (e) => events.push(`${e.type}:${"nodeId" in e ? e.nodeId : ""}`) });
    expect(events).toContain("node-start:t");
    expect(events).toContain("node-done:a");
    expect(events).toContain("node-error:o");
    expect(result.status).toBe("error"); // un node a échoué
  });

  it("skips disabled nodes (passes inputs through to downstream)", async () => {
    const g = {
      nodes: [
        { id: "t", kind: "trigger", type: "cron", position: { x: 0, y: 0 }, data: { label: "Cron" } },
        { id: "a", kind: "agent", type: "agent", position: { x: 0, y: 0 }, data: { label: "Agent", config: {}, disabled: true } },
        { id: "o", kind: "output", type: "notification", position: { x: 0, y: 0 }, data: { label: "Notif", config: {} } },
      ],
      edges: [{ id: "e1", source: "t", target: "a" }, { id: "e2", source: "a", target: "o" }],
    };
    const events: string[] = [];
    const okRuntime: Record<string, NodeRuntime> = {
      cron: { run: () => Promise.resolve({ ok: true, output: { fired: true } }) },
      agent: { run: () => Promise.resolve({ ok: true, output: { should: "not run" } }) },
      notification: { run: (_n, inputs) => Promise.resolve({ ok: true, output: { got: inputs } }) },
    };
    const result = await runGraph(g, { runtime: okRuntime, onEvent: (e) => events.push(`${e.type}:${"nodeId" in e ? e.nodeId : ""}`) });
    expect(events).toContain("node-skipped:a");
    expect(events).not.toContain("node-start:a");
    expect(result.status).toBe("success");
  });

  it("skips downstream nodes when an upstream dependency failed", async () => {
    const events: string[] = [];
    let notificationRan = false;
    const g = {
      nodes: [
        { id: "t", kind: "trigger", type: "cron", position: { x: 0, y: 0 }, data: { label: "Cron" } },
        { id: "a", kind: "agent", type: "agent", position: { x: 0, y: 0 }, data: { label: "Agent", config: {} } },
        { id: "o", kind: "output", type: "notification", position: { x: 0, y: 0 }, data: { label: "Notif", config: { message: "do not send" } } },
      ],
      edges: [{ id: "e1", source: "t", target: "a" }, { id: "e2", source: "a", target: "o" }],
    };
    const rt: Record<string, NodeRuntime> = {
      cron: { run: () => Promise.resolve({ ok: true, output: { fired: true } }) },
      agent: { run: () => Promise.resolve({ ok: false, error: "llm down" }) },
      notification: { run: () => { notificationRan = true; return Promise.resolve({ ok: true, output: { notified: true } }); } },
    };

    const result = await runGraph(g, {
      runtime: rt,
      onEvent: (e) => events.push(`${e.type}:${"nodeId" in e ? e.nodeId : e.status}`),
    });

    expect(result.status).toBe("error");
    expect(notificationRan).toBe(false);
    expect(events).toContain("node-error:a");
    expect(events).toContain("node-skipped:o");
  });

  it("resolves {{$:...}} config refs from upstream output before running a node", async () => {
    const g = {
      nodes: [
        { id: "src", kind: "tool", type: "legifrance", position: { x: 0, y: 0 }, data: { label: "Légifrance", config: {} } },
        { id: "out", kind: "output", type: "notification", position: { x: 0, y: 0 }, data: { label: "Notif", config: { message: "Trouvé {{$:src:count}} arrêts" } } },
      ],
      edges: [{ id: "e", source: "src", target: "out" }],
    };
    let seenMessage = "";
    const rt: Record<string, NodeRuntime> = {
      legifrance: { run: () => Promise.resolve({ ok: true, output: { count: 3 } }) },
      notification: { run: (n) => { seenMessage = String((n.data.config ?? {}).message); return Promise.resolve({ ok: true, output: {} }); } },
    };
    await runGraph(g, { runtime: rt, onEvent: () => {} });
    expect(seenMessage).toBe("Trouvé 3 arrêts");
  });

  it("ancestorSubgraph keeps the node + its transitive predecessors", () => {
    const sub = ancestorSubgraph(graph, "a");
    expect(sub.nodes.map((n) => n.id).sort()).toEqual(["a", "t"]);
    expect(sub.edges.map((e) => e.id)).toEqual(["e1"]);
  });
});

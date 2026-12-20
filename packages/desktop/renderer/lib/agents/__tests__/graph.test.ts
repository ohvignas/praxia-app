// packages/desktop/renderer/lib/agents/__tests__/graph.test.ts
import { describe, it, expect } from "vitest";
import { toReactFlow, fromReactFlow, summarizeGraph, stepCountLabel, type AgentGraph } from "../graph";

const graph: AgentGraph = {
  nodes: [
    { id: "t1", kind: "trigger", type: "cron", position: { x: 0, y: 0 }, data: { label: "Vendredi 7h" } },
    { id: "a1", kind: "agent", type: "agent", position: { x: 200, y: 0 }, data: { label: "Sentinelle" } },
  ],
  edges: [{ id: "e1", source: "t1", target: "a1" }],
};

describe("graph mapping", () => {
  it("round-trips graph <-> react-flow", () => {
    const rf = toReactFlow(graph);
    expect(rf.nodes).toHaveLength(2);
    expect(rf.nodes[0]?.type).toBe("praxia");
    expect(rf.edges).toHaveLength(1);
    const back = fromReactFlow(rf.nodes, rf.edges);
    expect(back).toEqual(graph);
  });

  it("summarizes trigger label + step count", () => {
    const s = summarizeGraph(graph);
    expect(s.triggerLabel).toBe("Vendredi 7h");
    expect(s.stepCount).toBe(2);
  });

  it("handles empty graph", () => {
    const s = summarizeGraph({ nodes: [], edges: [] });
    expect(s.triggerLabel).toBe("Aucun déclencheur");
    expect(s.stepCount).toBe(0);
  });
});

describe("stepCountLabel", () => {
  it("accorde le mot étape", () => {
    expect(stepCountLabel(0)).toBe("Aucune étape");
    expect(stepCountLabel(1)).toBe("1 étape");
    expect(stepCountLabel(2)).toBe("2 étapes");
  });
});

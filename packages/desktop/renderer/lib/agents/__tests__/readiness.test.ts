import { describe, expect, it } from "vitest";
import { getAgentRunReadiness } from "../readiness";

describe("getAgentRunReadiness", () => {
  it("blocks an empty graph with an honest reason", () => {
    expect(getAgentRunReadiness({ nodes: [], edges: [] })).toEqual({
      canRun: false,
      reason: "Ajoutez au moins un module avant de tester cet agent.",
    });
  });

  it("allows a graph with at least one module", () => {
    expect(
      getAgentRunReadiness({
        nodes: [
          {
            id: "t",
            kind: "trigger",
            type: "cron",
            position: { x: 0, y: 0 },
            data: { label: "Tous les vendredis" },
          },
        ],
        edges: [],
      }),
    ).toEqual({ canRun: true, reason: null });
  });
});

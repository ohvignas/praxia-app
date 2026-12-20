import { describe, it, expect } from "vitest";
import { AGENT_TEMPLATES } from "../templates";

describe("AGENT_TEMPLATES", () => {
  it("exposes standard and premium templates with valid graphs", () => {
    expect(AGENT_TEMPLATES.filter((t) => t.tier === "standard").length).toBeGreaterThanOrEqual(2);
    expect(AGENT_TEMPLATES.filter((t) => t.tier === "premium").length).toBeGreaterThanOrEqual(2);
    for (const t of AGENT_TEMPLATES) {
      expect(["standard", "premium"]).toContain(t.tier);
      expect(t.name).toBeTruthy();
      expect(t.description).toBeTruthy();
      expect(t.graph.nodes.length).toBeGreaterThan(0);
      const ids = new Set(t.graph.nodes.map((n) => n.id));
      for (const e of t.graph.edges) {
        expect(ids.has(e.source)).toBe(true);
        expect(ids.has(e.target)).toBe(true);
      }
    }
  });
});

// packages/desktop/renderer/lib/agents/__tests__/node-config.test.ts
import { describe, it, expect } from "vitest";
import { NODE_CONFIG_SCHEMAS, defaultConfig, summarizeConfig } from "../node-config";

describe("node-config registry", () => {
  it("has a schema for every block type used in the builder", () => {
    expect(NODE_CONFIG_SCHEMAS.cron!.fields.length).toBeGreaterThan(0);
    expect(NODE_CONFIG_SCHEMAS.agent!.fields.some((f) => f.key === "instruction")).toBe(true);
    expect(NODE_CONFIG_SCHEMAS.legifrance!.fields.some((f) => f.key === "query")).toBe(true);
  });
  it("builds defaults from a schema", () => {
    const d = defaultConfig("trigger", "cron");
    expect(d).toHaveProperty("frequency");
  });
  it("summarizes a configured node in one line", () => {
    expect(summarizeConfig({ kind: "trigger", type: "cron", config: { frequency: "weekly", time: "07:00" } }))
      .toMatch(/07:00/);
    expect(summarizeConfig({ kind: "agent", type: "agent", config: {} })).toBe("Non configuré");
  });
});

import { describe, expect, it } from "vitest";

import { toAgentSummary } from "../../../src/api/v1/praxia/agents/to-summary.js";
import type { AgentDef } from "../../../src/persistence/agent-store.js";

const base: AgentDef = {
  id: "11111111-1111-1111-1111-111111111111",
  cabinet_id: "cab",
  name: "Rédacteur",
  description: "",
  system_prompt: "",
  model: "praxia-local",
  graph: { nodes: [], edges: [] },
  status: "active",
  updated_at: "2026-08-01T00:00:00.000Z",
  published_version: 1,
  created_at: "2026-07-01T00:00:00.000Z",
};

describe("toAgentSummary", () => {
  it("maps active AgentDef to AgentSummary", () => {
    const summary = toAgentSummary({
      id: "11111111-1111-1111-1111-111111111111",
      cabinet_id: "cab",
      name: "Rédacteur",
      description: "",
      system_prompt: "",
      model: "praxia-local",
      graph: { nodes: [], edges: [] },
      status: "active",
      updated_at: "2026-08-01T00:00:00.000Z",
      published_version: 1,
      created_at: "2026-07-01T00:00:00.000Z",
    });
    expect(summary).toEqual({
      id: "11111111-1111-1111-1111-111111111111",
      slug: "11111111-1111-1111-1111-111111111111",
      name: "Rédacteur",
      active: true,
      last_run_at: "2026-08-01T00:00:00.000Z",
    });
  });

  it("draft is not active", () => {
    expect(toAgentSummary({ ...base, status: "draft" }).active).toBe(false);
  });

  it("paused is not active", () => {
    expect(toAgentSummary({ ...base, status: "paused" }).active).toBe(false);
  });

  it("uses a name-derived slug when id is not a UUID", () => {
    const summary = toAgentSummary({ ...base, id: "redacteur-local", name: "Mon Agent" });
    expect(summary.slug).toBe("mon-agent");
  });

  it("maps missing updated_at to last_run_at null", () => {
    expect(toAgentSummary({ ...base, updated_at: null }).last_run_at).toBeNull();
  });
});

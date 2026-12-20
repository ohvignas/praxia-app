import type { AgentDef } from "../../../../persistence/agent-store.js";
import type { AgentSummary } from "../types.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function slugFromDef(def: Pick<AgentDef, "id" | "name">): string {
  if (UUID_RE.test(def.id)) return def.id;
  return def.name.toLowerCase().replace(/\s+/g, "-");
}

/**
 * Maps an AgentDef row to the GET /v1/agents summary.
 * last_run_at is the def's updated_at, not a real last run
 * (true last_run_at needs RunStore — separate ticket).
 */
export function toAgentSummary(def: AgentDef): AgentSummary {
  return {
    id: def.id,
    slug: slugFromDef(def),
    name: def.name,
    active: def.status === "active",
    last_run_at: def.updated_at,
  };
}

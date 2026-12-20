import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export type AgentNodeKind = "trigger" | "agent" | "tool" | "logic" | "output";
export interface AgentGraphNode {
  id: string;
  kind: AgentNodeKind;
  type: string;
  position: { x: number; y: number };
  data: Record<string, unknown>;
}
export interface AgentGraphEdge { id: string; source: string; target: string }
export interface AgentGraph { nodes: AgentGraphNode[]; edges: AgentGraphEdge[] }
export type AgentStatus = "draft" | "active" | "paused";

export const EMPTY_GRAPH: AgentGraph = { nodes: [], edges: [] };

export interface AgentDef {
  id: string;
  cabinet_id: string;
  name: string;
  description: string;
  system_prompt: string;
  model: string;
  graph: AgentGraph;
  status: AgentStatus;
  updated_at: string | null;
  published_version: number;
  created_at: string;
}

interface AgentRow {
  id: string; cabinet_id: string; name: string; description: string;
  system_prompt: string; model: string; graph: string; status: string;
  updated_at: string | null; published_version: number; created_at: string;
}

function parseGraph(raw: string): AgentGraph {
  try {
    const g = JSON.parse(raw) as Partial<AgentGraph>;
    return { nodes: Array.isArray(g.nodes) ? g.nodes : [], edges: Array.isArray(g.edges) ? g.edges : [] };
  } catch {
    return { nodes: [], edges: [] };
  }
}

const SELECT_COLS = "id, cabinet_id, name, description, system_prompt, model, graph, status, updated_at, published_version, created_at";

export class AgentStore {
  constructor(private readonly db: DatabaseType) {}

  private toDef(row: AgentRow): AgentDef {
    return {
      id: row.id, cabinet_id: row.cabinet_id, name: row.name, description: row.description,
      system_prompt: row.system_prompt, model: row.model,
      graph: parseGraph(row.graph), status: (row.status as AgentStatus) || "draft",
      updated_at: row.updated_at ?? null, published_version: row.published_version ?? 0,
      created_at: row.created_at,
    };
  }

  create(input: {
    id?: string; cabinet_id: string; name: string; description: string;
    system_prompt: string; model?: string; graph?: AgentGraph; status?: AgentStatus; is_seed?: boolean;
  }): AgentDef {
    const id = input.id ?? randomUUID();
    const created_at = new Date().toISOString();
    const model = input.model ?? "praxia-local";
    const graph = input.graph ?? EMPTY_GRAPH;
    const status = input.status ?? "draft";
    this.db
      .prepare(
        "INSERT INTO agent_def (id, cabinet_id, name, description, system_prompt, model, graph, status, is_seed, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
      )
      .run(id, input.cabinet_id, input.name, input.description, input.system_prompt, model, JSON.stringify(graph), status, input.is_seed ? 1 : 0, created_at);
    return { id, cabinet_id: input.cabinet_id, name: input.name, description: input.description, system_prompt: input.system_prompt, model, graph, status, updated_at: null, published_version: 0, created_at };
  }

  update(input: {
    id: string; cabinet_id: string; name: string; description: string;
    system_prompt: string; model: string; graph?: AgentGraph; status?: AgentStatus;
  }): AgentDef | null {
    const sets = ["name = ?", "description = ?", "system_prompt = ?", "model = ?", "updated_at = ?"];
    const vals: unknown[] = [input.name, input.description, input.system_prompt, input.model, new Date().toISOString()];
    if (input.graph !== undefined) { sets.push("graph = ?"); vals.push(JSON.stringify(input.graph)); }
    if (input.status !== undefined) {
      sets.push("status = ?"); vals.push(input.status);
      if (input.status === "active") sets.push("published_version = published_version + 1");
    }
    vals.push(input.id, input.cabinet_id);
    const res = this.db.prepare(`UPDATE agent_def SET ${sets.join(", ")} WHERE id = ? AND cabinet_id = ?`).run(...vals);
    if (res.changes === 0) return null;
    return this.get({ id: input.id, cabinet_id: input.cabinet_id });
  }

  get(args: { id: string; cabinet_id: string }): AgentDef | null {
    const row = this.db
      .prepare(`SELECT ${SELECT_COLS} FROM agent_def WHERE id = ? AND cabinet_id = ?`)
      .get(args.id, args.cabinet_id) as AgentRow | undefined;
    return row ? this.toDef(row) : null;
  }

  list(args: { cabinet_id: string }): AgentDef[] {
    const rows = this.db
      .prepare(`SELECT ${SELECT_COLS} FROM agent_def WHERE cabinet_id = ? ORDER BY created_at ASC, name ASC`)
      .all(args.cabinet_id) as AgentRow[];
    return rows.map((r) => this.toDef(r));
  }
}

import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export type RunStatus = "running" | "success" | "error";
export type StepStatus = "running" | "done" | "error";
export interface RunStep { id: string; run_id: string; node_id: string; node_label: string; status: StepStatus; output: string | null; error: string | null; ordinal: number }
export interface AgentRun { id: string; cabinet_id: string; agent_id: string; status: RunStatus; started_at: string; finished_at: string | null; error: string | null }
export interface AgentRunWithSteps extends AgentRun { steps: RunStep[] }

export class RunStore {
  constructor(private readonly db: DatabaseType) {}

  createRun(input: { cabinet_id: string; agent_id: string }): AgentRun {
    const id = randomUUID();
    const started_at = new Date().toISOString();
    this.db.prepare("INSERT INTO agent_run (id, cabinet_id, agent_id, status, started_at, finished_at, error) VALUES (?,?,?,?,?,NULL,NULL)")
      .run(id, input.cabinet_id, input.agent_id, "running", started_at);
    return { id, cabinet_id: input.cabinet_id, agent_id: input.agent_id, status: "running", started_at, finished_at: null, error: null };
  }

  addStep(s: { run_id: string; node_id: string; node_label: string; status: StepStatus; output?: string | null; error?: string | null; ordinal: number }): void {
    this.db.prepare("INSERT INTO agent_run_step (id, run_id, node_id, node_label, status, output, error, ordinal) VALUES (?,?,?,?,?,?,?,?)")
      .run(randomUUID(), s.run_id, s.node_id, s.node_label, s.status, s.output ?? null, s.error ?? null, s.ordinal);
  }

  finishRun(args: { id: string; cabinet_id: string; status: RunStatus; error?: string | null }): void {
    this.db.prepare("UPDATE agent_run SET status = ?, finished_at = ?, error = ? WHERE id = ? AND cabinet_id = ?")
      .run(args.status, new Date().toISOString(), args.error ?? null, args.id, args.cabinet_id);
  }

  list(args: { cabinet_id: string; agent_id: string }): AgentRunWithSteps[] {
    const runs = this.db.prepare("SELECT * FROM agent_run WHERE cabinet_id = ? AND agent_id = ? ORDER BY started_at DESC LIMIT 50")
      .all(args.cabinet_id, args.agent_id) as AgentRun[];
    return runs.map((r) => ({
      ...r,
      steps: this.db.prepare("SELECT * FROM agent_run_step WHERE run_id = ? ORDER BY ordinal ASC").all(r.id) as RunStep[],
    }));
  }
}

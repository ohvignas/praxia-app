import { z } from "zod";
import type { AgentGraph, AgentStatus } from "../../../../persistence/agent-store.js";

export const AgentNodeSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["trigger", "agent", "tool", "logic", "output"]),
  type: z.string().min(1).max(64),
  position: z.object({ x: z.number(), y: z.number() }),
  data: z.record(z.unknown()).default({}),
});
export const AgentEdgeSchema = z.object({ id: z.string().min(1), source: z.string().min(1), target: z.string().min(1) });
export const AgentGraphSchema = z.object({
  nodes: z.array(AgentNodeSchema).max(100).default([]),
  edges: z.array(AgentEdgeSchema).max(200).default([]),
});
export const AgentStatusSchema = z.enum(["draft", "active", "paused"]);

export const AgentDefCreateRequest = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(280).default(""),
  system_prompt: z.string().trim().min(1).max(8000),
  model: z.string().trim().min(1).max(120).optional(),
});
export type AgentDefCreateRequestBody = z.input<typeof AgentDefCreateRequest>;

export const AgentDefUpdateRequest = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(280).default(""),
  system_prompt: z.string().trim().min(1).max(8000),
  model: z.string().trim().min(1).max(120),
  graph: AgentGraphSchema.optional(),
  status: AgentStatusSchema.optional(),
});

export interface AgentDefSummary {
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

export interface AgentDefListResponse {
  data: AgentDefSummary[];
}

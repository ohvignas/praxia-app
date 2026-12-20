import { apiFetch, resolveBridge } from "./client";
import type { AgentGraph, AgentStatus } from "@/lib/agents/graph";

export interface AgentDefDto {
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

export interface AgentDefsListResponse {
  data: AgentDefDto[];
}

export async function listAgentDefs(): Promise<AgentDefsListResponse> {
  return apiFetch<AgentDefsListResponse>("/v1/agent-defs");
}

export async function getAgentDef(id: string): Promise<AgentDefDto> {
  return apiFetch<AgentDefDto>(`/v1/agent-defs/${encodeURIComponent(id)}`);
}

export async function createAgentDef(input: {
  name: string;
  description: string;
  system_prompt: string;
}): Promise<AgentDefDto> {
  return apiFetch<AgentDefDto>("/v1/agent-defs", { method: "POST", body: JSON.stringify(input) });
}

export async function updateAgentDef(
  id: string,
  input: { name: string; description: string; system_prompt: string; model: string; graph?: AgentGraph; status?: AgentStatus },
): Promise<AgentDefDto> {
  return apiFetch<AgentDefDto>(`/v1/agent-defs/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export interface RunEvent { type: string; nodeId?: string; label?: string; output?: unknown; error?: string; status?: string }

export async function testAgent(
  id: string,
  onEvent: (e: RunEvent) => void,
  options: { graph?: AgentGraph; untilNodeId?: string } = {},
): Promise<void> {
  const { baseUrl, token } = await resolveBridge();
  const body: { graph?: AgentGraph; untilNodeId?: string } = {};
  if (options.graph) body.graph = options.graph;
  if (options.untilNodeId) body.untilNodeId = options.untilNodeId;
  const res = await fetch(`${baseUrl}/v1/agent-defs/${encodeURIComponent(id)}/test`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) throw new Error(`test failed: HTTP ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const frames = buf.split("\n\n");
    buf = frames.pop() ?? "";
    for (const f of frames) {
      const line = f.replace(/^data: /, "").trim();
      if (line) { try { onEvent(JSON.parse(line) as RunEvent); } catch { /* ignore partial */ } }
    }
  }
}

export async function listRuns(id: string): Promise<{ data: unknown[] }> {
  return apiFetch(`/v1/agent-defs/${encodeURIComponent(id)}/runs`);
}

// Handlers agents : list + run async.
import {
  AgentRunRequest,
  type AgentRunStartedResponse,
  type AgentSummary,
} from "../types.js";
import { z } from "zod";
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import { AgentGraphSchema } from "../agent-defs/types.js";
import { runGraph, ancestorSubgraph, type ExecEvent, type ExecGraph } from "./executor.js";
import { NODE_RUNTIME } from "./node-runtime.js";
import type { NotificationStore } from "../../../../persistence/notification-store.js";

export async function handleListAgents(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ data: AgentSummary[] }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  const data = await ctx.agents.list({ cabinet_id: identity.cabinetId, user_id: identity.userId });
  return { ok: true, status: 200, body: { data } };
}

export async function handleRunAgent(
  agentId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<AgentRunStartedResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!/^[a-f0-9-]{10,}$/i.test(agentId)) {
    return praxiaError(400, "invalid_request_error", "invalid agent id");
  }

  const parsed = AgentRunRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  let res: AgentRunStartedResponse;
  try {
    res = await ctx.agents.startRun({
      agent_id: agentId,
      cabinet_id: identity.cabinetId,
      user_id: identity.userId,
      request: parsed.data,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "agent run failed";
    return praxiaError(500, "server_error", msg);
  }

  await ctx.audit.log({
    action_type: "agent_run",
    user_id: identity.userId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });

  return { ok: true, status: 201, body: res };
}

function sse(event: ExecEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export interface TestAgentOutcome {
  ok: boolean;
  status: number;
  stream?: AsyncIterable<string>;
  body?: unknown;
}

const TestAgentRequest = z.object({
  graph: AgentGraphSchema.optional(),
  untilNodeId: z.string().min(1).optional(),
}).strict();

/** Crée une notification de fin de run d'agent (best-effort). No-op si le store est absent. */
export function emitAgentResultNotification(
  notifications: NotificationStore | null | undefined,
  args: { cabinet_id: string; runId: string | null; status: "running" | "success" | "error" },
): void {
  if (!notifications) return;
  const ok = args.status !== "error";
  notifications.create({
    cabinet_id: args.cabinet_id,
    type: "agent_result",
    severity: ok ? "info" : "warning",
    title: ok ? "Agent : exécution terminée" : "Agent : exécution échouée",
    body: ok ? "Le run de l'agent s'est terminé avec succès." : "Un module de l'agent a échoué. Ouvrez l'historique pour les détails.",
    related_entity_type: "agent_run",
    related_entity_id: args.runId,
    action_url: "#/team",
    dedup_key: null, // chaque run est distinct
  });
}

export async function handleTestAgent(
  agentId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  rawBody: unknown = {},
): Promise<TestAgentOutcome> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return { ok: false, status: 401, body: auth.body };
  const identity = auth as { userId: number; cabinetId: string };
  const parsed = TestAgentRequest.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return { ok: false, status: 400, body: { error: { message: parsed.error.message, type: "invalid_request_error" } } };
  }
  if (!ctx.agentDefs) return { ok: false, status: 500, body: { error: { message: "agent store unavailable" } } };
  const def = ctx.agentDefs.get({ id: agentId, cabinet_id: identity.cabinetId });
  if (!def) return { ok: false, status: 404, body: { error: { message: "Agent introuvable" } } };

  const run = ctx.runs?.createRun({ cabinet_id: identity.cabinetId, agent_id: agentId }) ?? null;
  const fullGraph = (parsed.data.graph ?? def.graph) as unknown as ExecGraph;
  // « Exécuter ce module » : on ne joue que la chaîne amont jusqu'au node visé.
  const graph = parsed.data.untilNodeId ? ancestorSubgraph(fullGraph, parsed.data.untilNodeId) : fullGraph;

  async function* stream(): AsyncGenerator<string> {
    const queue: string[] = [];
    let done = false;
    const runPromise = runGraph(graph, {
      runtime: NODE_RUNTIME,
      ctx: { praxia: ctx, cabinet_id: identity.cabinetId, user_id: identity.userId },
      onEvent: (e) => {
        queue.push(sse(e));
        if (run && ctx.runs && e.type === "node-done") ctx.runs.addStep({ run_id: run.id, node_id: e.nodeId, node_label: e.label, status: "done", output: JSON.stringify(e.output).slice(0, 4000), ordinal: queue.length });
        if (run && ctx.runs && e.type === "node-error") ctx.runs.addStep({ run_id: run.id, node_id: e.nodeId, node_label: e.label, status: "error", error: e.error, ordinal: queue.length });
      },
    }).then((r) => {
      done = true;
      if (run && ctx.runs) ctx.runs.finishRun({ id: run.id, cabinet_id: identity.cabinetId, status: r.status, error: r.status === "error" ? "échec d'un module" : null });
      // Best-effort : une erreur de persistance de la notif ne doit pas rejeter
      // la chaîne de fin de run (sinon erreur SSE alors que le run a réussi).
      try {
        emitAgentResultNotification(ctx.notifications, { cabinet_id: identity.cabinetId, runId: run?.id ?? null, status: r.status });
      } catch { /* best-effort */ }
    });
    while (!done || queue.length) {
      if (queue.length) { yield queue.shift() as string; }
      else { await new Promise((r) => setTimeout(r, 15)); }
    }
    await runPromise;
  }

  return { ok: true, status: 200, stream: stream() };
}

export async function handleListRuns(
  agentId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ data: unknown[] }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  const data = ctx.runs?.list({ cabinet_id: identity.cabinetId, agent_id: agentId }) ?? [];
  return { ok: true, status: 200, body: { data } };
}

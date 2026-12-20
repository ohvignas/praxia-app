// Handlers agent_def (Équipe IA / Agent-builder) : list / get / create / update.
import {
  authenticate,
  praxiaError, requireHostIdentity,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import {
  AgentDefCreateRequest,
  AgentDefUpdateRequest,
  type AgentDefListResponse,
  type AgentDefSummary,
} from "./types.js";

export async function handleListAgentDefs(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<AgentDefListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.agentDefs) return praxiaError(500, "api_error", "Agent store unavailable (encrypted database not mounted)");
  const data = ctx.agentDefs.list({ cabinet_id: identity.cabinetId }) as AgentDefSummary[];
  return { ok: true, status: 200, body: { data } };
}

export async function handleGetAgentDef(
  id: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<AgentDefSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.agentDefs) return praxiaError(500, "api_error", "Agent store unavailable (encrypted database not mounted)");
  const found = ctx.agentDefs.get({ id, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "Agent introuvable");
  return { ok: true, status: 200, body: found };
}

export async function handleCreateAgentDef(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<AgentDefSummary>> {
  // Agents partagés par tout le cabinet : écriture réservée au poste hôte.
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  const parsed = AgentDefCreateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  if (!ctx.agentDefs) return praxiaError(500, "api_error", "Agent store unavailable (encrypted database not mounted)");
  const created = ctx.agentDefs.create({
    cabinet_id: identity.cabinetId,
    name: parsed.data.name,
    description: parsed.data.description,
    system_prompt: parsed.data.system_prompt,
    ...(parsed.data.model ? { model: parsed.data.model } : {}),
  });
  return { ok: true, status: 201, body: created };
}

export async function handleUpdateAgentDef(
  id: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<AgentDefSummary>> {
  // Agents partagés par tout le cabinet : écriture réservée au poste hôte.
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  const parsed = AgentDefUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  if (!ctx.agentDefs) return praxiaError(500, "api_error", "Agent store unavailable (encrypted database not mounted)");
  const updated = ctx.agentDefs.update({
    id,
    cabinet_id: identity.cabinetId,
    name: parsed.data.name,
    description: parsed.data.description,
    system_prompt: parsed.data.system_prompt,
    model: parsed.data.model,
    ...(parsed.data.graph ? { graph: parsed.data.graph } : {}),
    ...(parsed.data.status ? { status: parsed.data.status } : {}),
  });
  if (!updated) return praxiaError(404, "not_found", "Agent introuvable");
  return { ok: true, status: 200, body: updated };
}

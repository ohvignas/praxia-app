// Handlers membres (Équipe) : list / create. Branchés sur le MemberStore chiffré.
import {
  authenticate,
  praxiaError, requireHostIdentity,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import { MemberCreateRequest, type MemberListResponse, type MemberSummary } from "./types.js";

export async function handleListMembers(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<MemberListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!ctx.members) {
    return praxiaError(500, "api_error", "Member store unavailable (encrypted database not mounted)");
  }

  const data = ctx.members.list({ cabinet_id: identity.cabinetId }) as MemberSummary[];
  return { ok: true, status: 200, body: { data } };
}

export async function handleCreateMember(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<MemberSummary>> {
  // Membres du cabinet : poste hôte uniquement (jamais un poste Link).
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  const parsed = MemberCreateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.members) {
    return praxiaError(500, "api_error", "Member store unavailable (encrypted database not mounted)");
  }

  const created = ctx.members.create({
    cabinet_id: identity.cabinetId,
    name: parsed.data.name,
    email: parsed.data.email,
    role: parsed.data.role,
  });

  await ctx.audit.log({
    action_type: "config_change",
    user_id: identity.userId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });

  return { ok: true, status: 201, body: created };
}

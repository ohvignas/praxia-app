// Handlers Cabinet (réglages) : get / update. Branchés sur le CabinetStore chiffré.
import {
  authenticate,
  praxiaError, requireHostIdentity,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import { CabinetUpdateRequest, type CabinetView } from "./types.js";

export async function handleGetCabinet(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<CabinetView>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!ctx.cabinet) {
    return praxiaError(500, "api_error", "Cabinet store unavailable (encrypted database not mounted)");
  }

  const cabinet = ctx.cabinet.get(identity.cabinetId);
  if (!cabinet) return praxiaError(404, "invalid_request_error", "Cabinet not found");
  return { ok: true, status: 200, body: cabinet };
}

export async function handleUpdateCabinet(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<CabinetView>> {
  // Nom et juridiction du cabinet : poste hôte uniquement (jamais un poste Link).
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  const parsed = CabinetUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.cabinet) {
    return praxiaError(500, "api_error", "Cabinet store unavailable (encrypted database not mounted)");
  }

  const updated = ctx.cabinet.update({
    id: identity.cabinetId,
    name: parsed.data.name,
    jurisdiction_id: parsed.data.jurisdiction_id,
  });
  if (!updated) return praxiaError(404, "invalid_request_error", "Cabinet not found");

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

  return { ok: true, status: 200, body: updated };
}

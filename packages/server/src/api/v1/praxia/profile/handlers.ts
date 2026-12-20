// Handlers Profil (identité avocat) : get / update. Branchés sur le ProfileStore chiffré.
import {
  authenticate,
  praxiaError, requireHostIdentity,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import { ProfileUpdateRequest, type ProfileView } from "./types.js";

function toView(record: {
  display_name: string;
  barreau: string;
  toque: string;
  specialties: string[];
  phone: string;
  email: string;
  updated_at: string | null;
}): ProfileView {
  return {
    display_name: record.display_name,
    barreau: record.barreau,
    toque: record.toque,
    specialties: record.specialties,
    phone: record.phone,
    email: record.email,
    updated_at: record.updated_at,
  };
}

export async function handleGetProfile(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ProfileView>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!ctx.profile) {
    return praxiaError(500, "api_error", "Profile store unavailable (encrypted database not mounted)");
  }

  return { ok: true, status: 200, body: toView(ctx.profile.get({ cabinet_id: identity.cabinetId })) };
}

export async function handleUpdateProfile(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ProfileView>> {
  // Profil de l'avocat titulaire (un seul par cabinet) : poste hôte uniquement.
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  const parsed = ProfileUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.profile) {
    return praxiaError(500, "api_error", "Profile store unavailable (encrypted database not mounted)");
  }

  const saved = ctx.profile.upsert({
    cabinet_id: identity.cabinetId,
    display_name: parsed.data.display_name,
    barreau: parsed.data.barreau,
    toque: parsed.data.toque,
    specialties: parsed.data.specialties,
    phone: parsed.data.phone,
    email: parsed.data.email,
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

  return { ok: true, status: 200, body: toView(saved) };
}

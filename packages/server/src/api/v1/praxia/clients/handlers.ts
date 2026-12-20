// Handlers clients : list / create / get / update. Branchés sur le ClientStore chiffré.
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import {
  ClientCreateRequest,
  ClientUpdateRequest,
  type ClientDetailResponse,
  type ClientListResponse,
  type ClientSummary,
} from "./types.js";

export async function handleListClients(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ClientListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  if (!ctx.clients) {
    return praxiaError(500, "api_error", "Client store unavailable (encrypted database not mounted)");
  }

  const data = ctx.clients.list({ cabinet_id: identity.cabinetId });
  return { ok: true, status: 200, body: { data } };
}

export async function handleCreateClient(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ClientSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  const parsed = ClientCreateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.clients) {
    return praxiaError(500, "api_error", "Client store unavailable (encrypted database not mounted)");
  }

  const emails =
    parsed.data.emails ??
    (parsed.data.email ? [parsed.data.email] : undefined);
  const created = ctx.clients.create({
    cabinet_id: identity.cabinetId,
    name: parsed.data.name,
    kind: parsed.data.kind,
    contact: parsed.data.contact ?? parsed.data.email,
    phone: parsed.data.phone,
    ...(emails ? { emails } : {}),
    address_line: parsed.data.address_line,
    postal_code: parsed.data.postal_code,
    city: parsed.data.city,
    siret: parsed.data.siret,
    notes: parsed.data.notes,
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

export async function handleGetClient(
  clientId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ClientDetailResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  if (!ctx.clients?.get || !ctx.clients.listAffaires) {
    return praxiaError(500, "api_error", "Client store unavailable (encrypted database not mounted)");
  }

  const client = ctx.clients.get({ id: clientId, cabinet_id: identity.cabinetId });
  if (!client) return praxiaError(404, "invalid_request_error", "Client introuvable.");

  return {
    ok: true,
    status: 200,
    body: {
      client,
      affaires: ctx.clients.listAffaires({ client_id: clientId, cabinet_id: identity.cabinetId }),
    },
  };
}

const KYC_FUTURE_DATE = "La date de vérification ne peut pas être postérieure à aujourd'hui.";

/** Jour local `YYYY-MM-DD` (le serveur tourne sur le Mac de l'avocat). */
function localToday(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export async function handleUpdateClient(
  clientId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ClientSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  const parsed = ClientUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  // Une vérification d'identité ne peut pas être datée de demain : ce serait une fausse
  // affirmation de conformité (faute de frappe sur l'année). Jour local de ce Mac.
  const verifiedAt = parsed.data.kyc_verified_at;
  if (verifiedAt && verifiedAt > localToday()) {
    return praxiaError(400, "invalid_request_error", KYC_FUTURE_DATE);
  }

  if (!ctx.clients?.update) {
    return praxiaError(500, "api_error", "Client store unavailable (encrypted database not mounted)");
  }

  const { name, kind, contact, phone, emails, address_line, postal_code, city, siret, notes } =
    parsed.data;
  const {
    kyc_id_type,
    kyc_id_reference,
    kyc_verified_at,
    kyc_verified_by,
    kyc_beneficial_owner,
    kyc_risk,
    kyc_notes,
  } = parsed.data;
  const patch: Parameters<NonNullable<typeof ctx.clients.update>>[0]["patch"] = {};
  if (name !== undefined) patch.name = name;
  if (kind !== undefined) patch.kind = kind;
  if (contact !== undefined) patch.contact = contact;
  if (phone !== undefined) patch.phone = phone;
  if (emails !== undefined) patch.emails = emails;
  if (address_line !== undefined) patch.address_line = address_line;
  if (postal_code !== undefined) patch.postal_code = postal_code;
  if (city !== undefined) patch.city = city;
  if (siret !== undefined) patch.siret = siret;
  if (notes !== undefined) patch.notes = notes;
  if (kyc_id_type !== undefined) patch.kyc_id_type = kyc_id_type;
  if (kyc_id_reference !== undefined) patch.kyc_id_reference = kyc_id_reference;
  if (kyc_verified_at !== undefined) patch.kyc_verified_at = kyc_verified_at;
  if (kyc_verified_by !== undefined) patch.kyc_verified_by = kyc_verified_by;
  if (kyc_beneficial_owner !== undefined) patch.kyc_beneficial_owner = kyc_beneficial_owner;
  if (kyc_risk !== undefined) patch.kyc_risk = kyc_risk;
  if (kyc_notes !== undefined) patch.kyc_notes = kyc_notes;

  const updated = ctx.clients.update({
    id: clientId,
    cabinet_id: identity.cabinetId,
    patch,
  });
  if (!updated) return praxiaError(404, "invalid_request_error", "Client introuvable.");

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

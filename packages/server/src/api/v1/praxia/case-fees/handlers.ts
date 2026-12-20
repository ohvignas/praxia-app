// Handlers du temps passé et de la convention d'honoraires d'une affaire.
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import {
  FeeAgreementPutRequest,
  TimeEntryCreateRequest,
  type FeeAgreementResponse,
  type FeeAgreementSummary,
  type TimeEntryListResponse,
  type TimeEntrySummary,
} from "./types.js";

function isSafeId(id: string): boolean {
  return /^[a-f0-9-]{10,}$/i.test(id) || /^[a-z0-9][a-z0-9_-]{1,127}$/i.test(id);
}

const STORE_UNAVAILABLE = "Fees store unavailable (encrypted database not mounted)";

/** Ni les descriptions ni les montants ne sont journalisés : seule la mutation l'est. */
async function auditMutation(ctx: PraxiaHandlerContext, userId: number, caseId: string): Promise<void> {
  await ctx.audit.log({
    action_type: "config_change",
    user_id: userId,
    case_file_id: caseId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });
}

export async function handleListTimeEntries(
  caseId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<TimeEntryListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!ctx.timeEntries) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const data = ctx.timeEntries.list({ cabinet_id: identity.cabinetId, case_id: caseId });
  return { ok: true, status: 200, body: { data } };
}

export async function handleCreateTimeEntry(
  caseId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<TimeEntrySummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  const parsed = TimeEntryCreateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  if (!ctx.timeEntries) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const created = ctx.timeEntries.create({
    cabinet_id: identity.cabinetId,
    case_id: caseId,
    work_date: parsed.data.work_date,
    minutes: parsed.data.minutes,
    description: parsed.data.description ?? "",
    billable: parsed.data.billable ?? true,
  });
  await auditMutation(ctx, identity.userId, caseId);
  return { ok: true, status: 201, body: created };
}

export async function handleDeleteTimeEntry(
  caseId: string,
  entryId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ deleted: boolean }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!isSafeId(entryId)) return praxiaError(400, "invalid_request_error", "invalid entry id");
  if (!ctx.timeEntries) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const deleted = ctx.timeEntries.delete({ id: entryId, cabinet_id: identity.cabinetId, case_id: caseId });
  if (!deleted) return praxiaError(404, "not_found", "Saisie introuvable");

  await auditMutation(ctx, identity.userId, caseId);
  return { ok: true, status: 200, body: { deleted: true } };
}

export async function handleGetFeeAgreement(
  caseId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<FeeAgreementResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!ctx.feeAgreements) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const data = ctx.feeAgreements.get({ cabinet_id: identity.cabinetId, case_id: caseId });
  return { ok: true, status: 200, body: { data } };
}

/** Remplace la convention. Les champs sans objet pour le mode choisi sont forcés à null. */
export async function handlePutFeeAgreement(
  caseId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<FeeAgreementSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  const parsed = FeeAgreementPutRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  if (!ctx.feeAgreements) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const d = parsed.data;
  const hourly = d.mode === "horaire" || d.mode === "mixte";
  const flat = d.mode === "forfait" || d.mode === "mixte";
  const success = d.mode === "resultat" || d.mode === "mixte";
  const saved = ctx.feeAgreements.upsert({
    cabinet_id: identity.cabinetId,
    case_id: caseId,
    mode: d.mode,
    hourly_rate_cents: hourly ? d.hourly_rate_cents ?? null : null,
    flat_fee_cents: flat ? d.flat_fee_cents ?? null : null,
    success_fee_pct: success ? d.success_fee_pct ?? null : null,
    vat_rate_pct: d.vat_rate_pct ?? null,
    signed_at: d.signed_at ?? null,
    notes: d.notes ?? null,
  });
  await auditMutation(ctx, identity.userId, caseId);
  return { ok: true, status: 200, body: saved };
}

// Handlers notes d'entretien d'une affaire : list / create / update / delete.
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import {
  CaseNoteCreateRequest,
  CaseNoteUpdateRequest,
  type CaseNoteListResponse,
  type CaseNoteSummary,
} from "./types.js";

function isSafeId(id: string): boolean {
  return /^[a-f0-9-]{10,}$/i.test(id) || /^[a-z0-9][a-z0-9_-]{1,127}$/i.test(id);
}

const STORE_UNAVAILABLE = "Note store unavailable (encrypted database not mounted)";

/** Le contenu des notes n'est jamais journalisé : seule la mutation l'est. */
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

export async function handleListCaseNotes(
  caseId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<CaseNoteListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!ctx.notes) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const data = ctx.notes.list({ cabinet_id: identity.cabinetId, case_id: caseId });
  return { ok: true, status: 200, body: { data } };
}

export async function handleCreateCaseNote(
  caseId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<CaseNoteSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  const parsed = CaseNoteCreateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  if (!ctx.notes) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const created = ctx.notes.create({ cabinet_id: identity.cabinetId, case_id: caseId, ...parsed.data });
  await auditMutation(ctx, identity.userId, caseId);
  return { ok: true, status: 201, body: created };
}

export async function handleUpdateCaseNote(
  caseId: string,
  noteId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<CaseNoteSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!isSafeId(noteId)) return praxiaError(400, "invalid_request_error", "invalid note id");
  const parsed = CaseNoteUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  if (!ctx.notes) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const updated = ctx.notes.update({ id: noteId, cabinet_id: identity.cabinetId, case_id: caseId, ...parsed.data });
  if (!updated) return praxiaError(404, "not_found", "Note introuvable");

  await auditMutation(ctx, identity.userId, caseId);
  return { ok: true, status: 200, body: updated };
}

export async function handleDeleteCaseNote(
  caseId: string,
  noteId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ deleted: boolean }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!isSafeId(noteId)) return praxiaError(400, "invalid_request_error", "invalid note id");
  if (!ctx.notes) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const deleted = ctx.notes.delete({ id: noteId, cabinet_id: identity.cabinetId, case_id: caseId });
  if (!deleted) return praxiaError(404, "not_found", "Note introuvable");

  await auditMutation(ctx, identity.userId, caseId);
  return { ok: true, status: 200, body: { deleted: true } };
}

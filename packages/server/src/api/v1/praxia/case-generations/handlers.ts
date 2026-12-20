// Handlers analyses / conclusions générées par affaire : lecture et enregistrement.
// Stockées dans la base chiffrée (SQLCipher), scopées cabinet + affaire.
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import {
  CaseGenerationKindSchema,
  CaseGenerationPutRequest,
  type CaseGenerationListResponse,
  type CaseGenerationSummary,
} from "./types.js";

function isSafeCaseId(caseId: string): boolean {
  return /^[a-f0-9-]{10,}$/i.test(caseId) || /^[a-z0-9][a-z0-9_-]{1,127}$/i.test(caseId);
}

const STORE_UNAVAILABLE = "Generation store unavailable (encrypted database not mounted)";

export async function handleListCaseGenerations(
  caseId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<CaseGenerationListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!ctx.caseGenerations) return praxiaError(500, "api_error", STORE_UNAVAILABLE);
  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const data = ctx.caseGenerations.list({ cabinet_id: identity.cabinetId, case_id: caseId }) as CaseGenerationSummary[];
  return { ok: true, status: 200, body: { data } };
}

export async function handlePutCaseGeneration(
  caseId: string,
  kind: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<CaseGenerationSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  const parsedKind = CaseGenerationKindSchema.safeParse(kind);
  if (!parsedKind.success) return praxiaError(400, "invalid_request_error", "invalid generation kind");
  const parsed = CaseGenerationPutRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.caseGenerations) return praxiaError(500, "api_error", STORE_UNAVAILABLE);
  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const saved = ctx.caseGenerations.put({
    cabinet_id: identity.cabinetId,
    case_id: caseId,
    kind: parsedKind.data,
    content: parsed.data.content,
    sources: parsed.data.sources.map((src) => ({
      n: src.n,
      type: src.type,
      label: src.label,
      snippet: src.snippet,
      ...(src.documentId !== undefined ? { documentId: src.documentId } : {}),
      ...(src.page !== undefined ? { page: src.page } : {}),
      ...(src.url !== undefined ? { url: src.url } : {}),
    })),
    generated_at: parsed.data.generated_at,
  }) as CaseGenerationSummary;

  await ctx.audit.log({
    action_type: "config_change",
    user_id: identity.userId,
    case_file_id: caseId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });

  return { ok: true, status: 200, body: saved };
}

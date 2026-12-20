// Handlers tâches de dossier : list / create / update (done) / delete.
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import { TaskCreateRequest, TaskUpdateRequest, type TaskListResponse, type TaskSummary } from "./types.js";

function isSafeCaseId(caseId: string): boolean {
  return /^[a-f0-9-]{10,}$/i.test(caseId) || /^[a-z0-9][a-z0-9_-]{1,127}$/i.test(caseId);
}

function isSafeTaskId(taskId: string): boolean {
  return /^[a-f0-9-]{10,}$/i.test(taskId) || /^[a-z0-9][a-z0-9_-]{1,127}$/i.test(taskId);
}

export async function handleListTasks(
  caseId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<TaskListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!ctx.tasks) return praxiaError(500, "api_error", "Task store unavailable (encrypted database not mounted)");

  const data = ctx.tasks.list({ cabinet_id: identity.cabinetId, case_id: caseId }) as TaskSummary[];
  return { ok: true, status: 200, body: { data } };
}

export async function handleCreateTask(
  caseId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<TaskSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");

  const parsed = TaskCreateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.tasks) return praxiaError(500, "api_error", "Task store unavailable (encrypted database not mounted)");

  const created = ctx.tasks.create({
    cabinet_id: identity.cabinetId,
    case_id: caseId,
    title: parsed.data.title,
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

export async function handleUpdateTask(
  caseId: string,
  taskId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<TaskSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!isSafeTaskId(taskId)) return praxiaError(400, "invalid_request_error", "invalid task id");

  const parsed = TaskUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.tasks) return praxiaError(500, "api_error", "Task store unavailable (encrypted database not mounted)");

  const updated = ctx.tasks.setDone({
    id: taskId,
    cabinet_id: identity.cabinetId,
    case_id: caseId,
    done: parsed.data.done,
  });

  if (!updated) return praxiaError(404, "not_found", "Tâche introuvable");
  return { ok: true, status: 200, body: updated };
}

export async function handleDeleteTask(
  caseId: string,
  taskId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ deleted: boolean }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!isSafeTaskId(taskId)) return praxiaError(400, "invalid_request_error", "invalid task id");

  if (!ctx.tasks) return praxiaError(500, "api_error", "Task store unavailable (encrypted database not mounted)");

  const deleted = ctx.tasks.delete({ id: taskId, cabinet_id: identity.cabinetId, case_id: caseId });
  if (!deleted) return praxiaError(404, "not_found", "Tâche introuvable");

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

  return { ok: true, status: 200, body: { deleted: true } };
}

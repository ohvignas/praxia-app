// Handlers historique conversations agent : list / create / get / patch / delete + messages list / append.
// SÉCURITÉ : tout est scopé sur identity.cabinetId — un fil d'un autre cabinet est invisible (404),
// jamais lu/modifié/supprimé. Le store rejette aussi tout accès cross-cabinet (double garde).
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import type { AgentThread, AgentThreadMessageRow } from "../../../../persistence/agent-thread-store.js";
import {
  ThreadCreateRequest,
  ThreadMessageAppendRequest,
  ThreadMessageFeedbackRequest,
  ThreadUpdateRequest,
  type ThreadListResponse,
  type ThreadMessageListResponse,
  type ThreadMessageView,
  type ThreadView,
} from "./types.js";
import { redactKeys } from "../agent/agent-error.js";
import { fallbackTitle } from "./title";

const STORE_UNAVAILABLE = "Agent thread store unavailable (encrypted database not mounted)";

function toView(thread: AgentThread): ThreadView {
  return {
    id: thread.id,
    title: thread.title,
    status: thread.status,
    pinned: thread.pinned,
    updated_at: thread.updated_at,
  };
}

function toMessageView(row: AgentThreadMessageRow): ThreadMessageView {
  return {
    id: row.id,
    parent_id: row.parent_id,
    format: row.format,
    content: row.content,
    feedback: row.feedback,
  };
}

export async function handleListThreads(
  caseId: string | undefined,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ThreadListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!ctx.agentThreads) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const threads = ctx.agentThreads.listThreads({
    cabinet_id: identity.cabinetId,
    case_id: caseId ?? null,
  });
  return { ok: true, status: 200, body: { data: threads.map(toView) } };
}

export async function handleCreateThread(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ThreadView>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  const parsed = ThreadCreateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.agentThreads) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  // Idempotent : retry client avec le même id → renvoie le fil existant (200), jamais 500.
  // null = l'id appartient à un autre cabinet → 404 (on ne révèle pas son existence).
  const created = ctx.agentThreads.createThread({
    id: parsed.data.id,
    cabinet_id: identity.cabinetId,
    case_id: parsed.data.caseId ?? null,
  });
  if (!created) return praxiaError(404, "not_found", "Conversation introuvable");
  return { ok: true, status: 200, body: toView(created) };
}

export async function handleGetThread(
  id: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ThreadView>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!ctx.agentThreads) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const thread = ctx.agentThreads.getThread({ id, cabinet_id: identity.cabinetId });
  if (!thread) return praxiaError(404, "not_found", "Conversation introuvable");
  return { ok: true, status: 200, body: toView(thread) };
}

export async function handlePatchThread(
  id: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ThreadView>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  const parsed = ThreadUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.agentThreads) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const updated = ctx.agentThreads.updateThread({
    id,
    cabinet_id: identity.cabinetId,
    ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
    ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
    ...(parsed.data.pinned !== undefined ? { pinned: parsed.data.pinned } : {}),
  });
  if (!updated) return praxiaError(404, "not_found", "Conversation introuvable");
  return { ok: true, status: 200, body: toView(updated) };
}

export async function handleGenerateThreadTitle(
  id: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ThreadView>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.agentThreads) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const thread = ctx.agentThreads.getThread({ id, cabinet_id: identity.cabinetId });
  if (!thread) return praxiaError(404, "not_found", "Conversation introuvable");

  const rawTurns: unknown[] = Array.isArray((rawBody as { turns?: unknown })?.turns)
    ? ((rawBody as { turns: unknown[] }).turns)
    : [];
  const turns = rawTurns
    .filter(
      (t): t is { role: "user" | "assistant"; text: string } => {
        if (typeof t !== "object" || t === null) return false;
        const turn = t as { role?: unknown; text?: unknown };
        return (
          (turn.role === "user" || turn.role === "assistant") &&
          typeof turn.text === "string" &&
          turn.text.trim().length > 0
        );
      },
    )
    .map((t) => ({ role: t.role, text: t.text.slice(0, 2000) }));

  const firstUserText = turns.find((t) => t.role === "user")?.text ?? "";
  let title: string;
  if (turns.length === 0) {
    title = thread.title?.trim() || "Nouvelle conversation";
  } else {
    try {
      const { generateTitleFromTurns } = await import("./title");
      const { resolveChatBackend } = await import("../../../../llm/chat-backend.js");
      title = await generateTitleFromTurns(
        turns,
        resolveChatBackend({ cabinet_id: identity.cabinetId, env: process.env, store: ctx.aiModelSettings }),
      );
      if (title === "Nouvelle conversation") title = fallbackTitle(firstUserText);
    } catch (err) {
      // Modèle indisponible → repli sur la troncature du 1er tour (jamais d'échec dur).
      // Message seul, clés masquées : pas d'objet d'erreur brut (il porterait les tours de la conversation).
      console.warn(
        "[agent-threads] génération titre LLM échouée, repli troncature:",
        redactKeys(err instanceof Error ? err.message : String(err)),
      );
      title = fallbackTitle(firstUserText);
    }
  }

  const updated = ctx.agentThreads.updateThread({ id, cabinet_id: identity.cabinetId, title });
  if (!updated) return praxiaError(404, "not_found", "Conversation introuvable");
  return { ok: true, status: 200, body: toView(updated) };
}

export async function handleDeleteThread(
  id: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ removed: true }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!ctx.agentThreads) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  // Existence + appartenance au cabinet : un fil d'un autre cabinet → 404 (jamais supprimé).
  const thread = ctx.agentThreads.getThread({ id, cabinet_id: identity.cabinetId });
  if (!thread) return praxiaError(404, "not_found", "Conversation introuvable");

  ctx.agentThreads.deleteThread({ id, cabinet_id: identity.cabinetId });
  return { ok: true, status: 200, body: { removed: true } };
}

export async function handleListMessages(
  threadId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ThreadMessageListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!ctx.agentThreads) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  // Le fil doit appartenir au cabinet — sinon 404 (jamais le contenu d'un autre cabinet).
  const thread = ctx.agentThreads.getThread({ id: threadId, cabinet_id: identity.cabinetId });
  if (!thread) return praxiaError(404, "not_found", "Conversation introuvable");

  const rows = ctx.agentThreads.listMessages({ thread_id: threadId, cabinet_id: identity.cabinetId });
  return { ok: true, status: 200, body: { data: rows.map(toMessageView) } };
}

export async function handleAppendMessage(
  threadId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ ok: true }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  const parsed = ThreadMessageAppendRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.agentThreads) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  // Le fil doit appartenir au cabinet — sinon 404 (on n'écrit jamais dans un fil d'un autre cabinet).
  const thread = ctx.agentThreads.getThread({ id: threadId, cabinet_id: identity.cabinetId });
  if (!thread) return praxiaError(404, "not_found", "Conversation introuvable");

  ctx.agentThreads.appendMessage({
    thread_id: threadId,
    cabinet_id: identity.cabinetId,
    id: parsed.data.id,
    parent_id: parsed.data.parent_id,
    format: parsed.data.format,
    content: parsed.data.content,
  });
  return { ok: true, status: 200, body: { ok: true } };
}

export async function handleSetMessageFeedback(
  threadId: string,
  messageId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ id: string; feedback: "positive" | "negative" | null }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  const parsed = ThreadMessageFeedbackRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.agentThreads) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  // Le fil doit appartenir au cabinet — sinon 404 (jamais le fil d'un autre cabinet).
  const thread = ctx.agentThreads.getThread({ id: threadId, cabinet_id: identity.cabinetId });
  if (!thread) return praxiaError(404, "not_found", "Conversation introuvable");

  const updated = ctx.agentThreads.setMessageFeedback({
    thread_id: threadId,
    cabinet_id: identity.cabinetId,
    message_id: messageId,
    feedback: parsed.data.feedback,
  });
  if (!updated) return praxiaError(404, "not_found", "Message introuvable");
  return { ok: true, status: 200, body: { id: messageId, feedback: parsed.data.feedback } };
}

// Renvoie le résumé de compaction du contexte pour un thread.
// Aucun résumé disponible = summary null (pas d'erreur).
export async function handleGetAgentThreadSummary(
  id: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ summary: string | null }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!ctx.agentThreads) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  // Vérifie que le thread appartient bien au cabinet (sécurité : accès cross-cabinet impossible).
  const thread = ctx.agentThreads.getThread({ id, cabinet_id: identity.cabinetId });
  if (!thread) return praxiaError(404, "not_found", "Conversation introuvable");

  const summary = ctx.conversationCompaction?.getSummary(id)?.summary ?? null;
  return { ok: true, status: 200, body: { summary } };
}

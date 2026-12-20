// Handlers messages (Messagerie interne du cabinet) : list / create.
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import { MessageCreateRequest, type MessageListResponse, type MessageSummary } from "./types.js";

export async function handleListMessages(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<MessageListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!ctx.messages) {
    return praxiaError(500, "api_error", "Message store unavailable (encrypted database not mounted)");
  }

  const data = ctx.messages.list({ cabinet_id: identity.cabinetId }) as MessageSummary[];
  return { ok: true, status: 200, body: { data } };
}

export async function handleCreateMessage(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<MessageSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  const parsed = MessageCreateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.messages) {
    return praxiaError(500, "api_error", "Message store unavailable (encrypted database not mounted)");
  }

  const created = ctx.messages.create({
    cabinet_id: identity.cabinetId,
    author_name: "Vous",
    body: parsed.data.body,
    case_id: parsed.data.case_id ?? null,
  });

  return { ok: true, status: 201, body: created };
}

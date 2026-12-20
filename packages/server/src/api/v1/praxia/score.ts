import { authenticate, type PraxiaHandlerContext, type PraxiaOutcome } from "./context.js";
import type { ScoreResponse } from "./types.js";

export async function handleGetScore(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<ScoreResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  const body = await ctx.score.computeCurrent({ cabinet_id: identity.cabinetId });
  return { ok: true, status: 200, body };
}

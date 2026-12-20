// Health check — pas d'auth requise (probe k8s/load balancer).
import type { PraxiaHandlerContext, PraxiaOutcome } from "./context.js";
import { webToolsDisabled } from "./agent/web-tools-policy.js";
import type { HealthResponse } from "./types.js";

export async function handleHealth(
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<HealthResponse>> {
  let body: HealthResponse;
  try {
    body = await ctx.health.check();
  } catch (e) {
    const msg = e instanceof Error ? e.message : "health check threw";
    body = {
      status: "down",
      checks: [{ name: "audit_chain", status: "down", message: msg }],
      generated_at: new Date().toISOString(),
    };
  }
  if (webToolsDisabled()) body = { ...body, web_tools: "disabled" };
  // Toujours 200 (probe), c'est le `status` qui informe.
  return { ok: true, status: 200, body };
}

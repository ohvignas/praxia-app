// Handler /v1/models — liste les modèles Ollama installés au format OpenAI.
import type { HandlerContext, HandlerOutcome } from "./handler-context.js";
import type { ModelsResponse } from "./openai-types.js";

export async function handleListModels(
  bearerToken: string | null,
  ctx: HandlerContext,
): Promise<HandlerOutcome<ModelsResponse>> {
  const requireAuth = ctx.requireAuth ?? true;
  if (requireAuth) {
    const id = await ctx.auth.verifyBearer(bearerToken);
    if (id === null) {
      return {
        ok: false,
        status: 401,
        body: { error: { message: "Invalid or missing Bearer token", type: "authentication_error" } },
      };
    }
  }

  let models: Array<{ name: string; size?: number }>;
  try {
    models = await ctx.llm.listModels();
  } catch {
    return {
      ok: false,
      status: 503,
      body: { error: { message: "ollama_unavailable", type: "server_error", code: "ollama_unavailable" } },
    };
  }

  const created = Math.floor(Date.now() / 1000);
  const body: ModelsResponse = {
    object: "list",
    data: models.map((m) => ({
      id: m.name,
      object: "model" as const,
      created,
      owned_by: "ollama",
    })),
  };
  return { ok: true, status: 200, body };
}

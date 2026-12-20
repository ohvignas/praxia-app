// Handler /v1/embeddings — drop-in OpenAI.
//
// Utilise Nomic Embed Text v1.5 via Ollama (ou modèle équivalent installé).
// PII scan optionnel sur input (count pour audit, pas de bloquage).
import { EmbeddingsRequest } from "./openai-types.js";
import type { EmbeddingsResponse } from "./openai-types.js";
import type { HandlerContext, HandlerOutcome } from "./handler-context.js";

function err(
  status: 400 | 401 | 500,
  type: string,
  message: string,
): HandlerOutcome<EmbeddingsResponse> {
  return { ok: false, status, body: { error: { message, type } } };
}

export async function handleEmbeddings(
  rawBody: unknown,
  bearerToken: string | null,
  ctx: HandlerContext,
): Promise<HandlerOutcome<EmbeddingsResponse>> {
  const requireAuth = ctx.requireAuth ?? true;
  if (requireAuth) {
    const id = await ctx.auth.verifyBearer(bearerToken);
    if (id === null) return err(401, "authentication_error", "Invalid or missing Bearer token");
  }

  const parsed = EmbeddingsRequest.safeParse(rawBody);
  if (!parsed.success) return err(400, "invalid_request_error", parsed.error.message);
  const req = parsed.data;

  const inputs = Array.isArray(req.input) ? req.input : [req.input];

  const data: Array<{ object: "embedding"; index: number; embedding: number[] }> = [];
  let promptTokens = 0;
  try {
    for (let i = 0; i < inputs.length; i++) {
      const text = inputs[i]!;
      const r = await ctx.llm.embed({ model: req.model, input: text });
      data.push({ object: "embedding", index: i, embedding: r.embedding });
      promptTokens += Math.max(1, Math.round(text.length / 4));
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "embedding failed";
    return err(500, "server_error", msg);
  }

  const body: EmbeddingsResponse = {
    object: "list",
    data,
    model: req.model,
    usage: { prompt_tokens: promptTokens, total_tokens: promptTokens },
  };
  return { ok: true, status: 200, body };
}

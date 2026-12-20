import { describe, expect, it } from "vitest";

import { handleListModels } from "../../src/api/v1/openai/models.js";
import { makeCtx } from "./_fixtures.js";

describe("handleListModels", () => {
  it("retourne la liste Ollama au format OpenAI", async () => {
    const ctx = makeCtx();
    const r = await handleListModels("valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok && !("stream" in r)) {
      expect(r.body.object).toBe("list");
      expect(r.body.data[0]?.id).toBe("qwen2.5:7b");
      expect(r.body.data[0]?.owned_by).toBe("ollama");
    }
  });

  it("401 sans token", async () => {
    const r = await handleListModels(null, makeCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("503 honnête si Ollama ne répond pas", async () => {
    const ctx = makeCtx();
    ctx.llm.listModels.mockRejectedValueOnce(new Error("connection refused"));
    const r = await handleListModels("valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.status).toBe(503);
      expect(r.body.error.message).toBe("ollama_unavailable");
      expect(r.body.error.code).toBe("ollama_unavailable");
    }
  });
});

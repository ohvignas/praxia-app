import { describe, expect, it } from "vitest";

import { handleEmbeddings } from "../../src/api/v1/openai/embeddings.js";
import { makeCtx } from "./_fixtures.js";

describe("handleEmbeddings", () => {
  it("retourne un embedding pour une string", async () => {
    const ctx = makeCtx();
    const r = await handleEmbeddings(
      { model: "nomic-embed-text:latest", input: "bonjour" },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok && !("stream" in r)) {
      expect(r.body.data).toHaveLength(1);
      expect(r.body.data[0]?.embedding).toEqual([0.1, 0.2, 0.3]);
      expect(r.body.usage.prompt_tokens).toBeGreaterThan(0);
    }
  });

  it("retourne N embeddings pour un array d'inputs", async () => {
    const ctx = makeCtx();
    const r = await handleEmbeddings(
      { model: "nomic-embed-text:latest", input: ["a", "b", "c"] },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok && !("stream" in r)) {
      expect(r.body.data).toHaveLength(3);
      expect(r.body.data.map((d) => d.index)).toEqual([0, 1, 2]);
    }
    expect(ctx.llm.embed).toHaveBeenCalledTimes(3);
  });

  it("401 sans token", async () => {
    const r = await handleEmbeddings(
      { model: "nomic-embed-text:latest", input: "x" },
      null,
      makeCtx(),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("400 si input vide", async () => {
    const r = await handleEmbeddings(
      { model: "nomic-embed-text:latest", input: [] },
      "valid-token",
      makeCtx(),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });
});

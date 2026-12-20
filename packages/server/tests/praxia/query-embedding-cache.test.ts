import { describe, it, expect, vi } from "vitest";
import { createQueryEmbeddingCache } from "../../src/api/v1/praxia/cases/query-embedding-cache.js";

describe("createQueryEmbeddingCache", () => {
  it("(a) same query twice → embed called ONCE, same vector returned", async () => {
    const vec = [0.1, 0.2, 0.3];
    const embed = vi.fn().mockResolvedValue(vec);
    const cachedEmbed = createQueryEmbeddingCache(embed);

    const first = await cachedEmbed("contrat de bail");
    const second = await cachedEmbed("contrat de bail");

    expect(embed).toHaveBeenCalledTimes(1);
    expect(first).toEqual(vec);
    expect(second).toEqual(vec);
  });

  it("(b) eviction: with max=2, re-querying the first (evicted) re-invokes embed", async () => {
    let call = 0;
    const embed = vi.fn().mockImplementation(() => Promise.resolve([call++]));
    const cachedEmbed = createQueryEmbeddingCache(embed, 2);

    await cachedEmbed("A"); // call 0 → [0], cached
    await cachedEmbed("B"); // call 1 → [1], cached — now at max (2)
    await cachedEmbed("C"); // call 2 → [2], A evicted (LRU), B+C in cache

    const callsBefore = embed.mock.calls.length; // 3
    await cachedEmbed("A"); // A was evicted → embed called again
    expect(embed.mock.calls.length).toBe(callsBefore + 1);
  });

  it("(c) LRU recency: touch A then add C → B evicted, A survives", async () => {
    const embed = vi.fn().mockResolvedValue([0]);
    const cachedEmbed = createQueryEmbeddingCache(embed, 2);

    // Setup: A(old) B(new) in cache
    await cachedEmbed("A"); // embed call #1
    await cachedEmbed("B"); // embed call #2, map order: A(oldest) B(newest)

    // Touch A: re-query hit → map order: B(oldest) A(newest)
    await cachedEmbed("A"); // hit, no embed call

    // Insert C: evicts B (oldest), map = {A, C}
    await cachedEmbed("C"); // embed call #3, B evicted

    // A is still cached — querying it must not cost an embed call
    const callsBefore = embed.mock.calls.length; // 3
    await cachedEmbed("A"); // should hit
    expect(embed.mock.calls.length).toBe(callsBefore); // no new call — A survived

    // B was evicted — querying it costs an embed call
    await cachedEmbed("B"); // miss
    expect(embed.mock.calls.length).toBe(callsBefore + 1); // B was evicted
  });
});

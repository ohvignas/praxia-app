import { describe, it, expect } from "vitest";
import { getResumableContext, newStreamId } from "../../../src/api/v1/praxia/agent/resumable";

describe("resumable context", () => {
  it("rejoue le flux produit même si le premier lecteur abandonne", async () => {
    const ctx = getResumableContext();
    const id = newStreamId();
    const enc = new TextEncoder();
    const src = () =>
      new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(enc.encode("a"));
          c.enqueue(enc.encode("b"));
          c.close();
        },
      });
    // First "reader": we do NOT read the returned stream (simulates a disconnected client).
    await ctx.run(id, src);
    // Second reader (resume): must get the full content.
    const resumed = await ctx.requireResume(id);
    const text = await new Response(resumed).text();
    expect(text).toBe("ab");
  });

  it("getResumableContext renvoie le même singleton", () => {
    expect(getResumableContext()).toBe(getResumableContext());
  });
});

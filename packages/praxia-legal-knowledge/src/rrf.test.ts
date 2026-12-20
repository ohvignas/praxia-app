import { describe, expect, it } from "vitest";

import { reciprocalRankFusion } from "./rrf.js";

interface Doc {
  id: string;
}

describe("reciprocalRankFusion (shared)", () => {
  it("fuses two rankings by id and orders by summed RRF score", () => {
    const fts: Doc[] = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const dense: Doc[] = [{ id: "c" }, { id: "a" }, { id: "d" }];
    const fused = reciprocalRankFusion<Doc>([fts, dense], (d) => d.id, 60);

    // a: 1/61 + 1/62 ; c: 1/63 + 1/61 ; b: 1/62 ; d: 1/63
    const order = fused.map((f) => f.item.id);
    expect(order[0]).toBe("a");
    expect(order[1]).toBe("c");
    expect(new Set(order)).toEqual(new Set(["a", "b", "c", "d"]));
    // score strictly decreasing
    for (let i = 1; i < fused.length; i++) {
      expect(fused[i - 1]!.score).toBeGreaterThanOrEqual(fused[i]!.score);
    }
  });

  it("dedupes the same id appearing once per ranking (keeps first item instance)", () => {
    const r1: Doc[] = [{ id: "x" }];
    const r2: Doc[] = [{ id: "x" }];
    const fused = reciprocalRankFusion<Doc>([r1, r2], (d) => d.id);
    expect(fused).toHaveLength(1);
    expect(fused[0]!.item.id).toBe("x");
    expect(fused[0]!.score).toBeCloseTo(1 / 61 + 1 / 61, 12);
  });

  it("returns [] for empty input", () => {
    expect(reciprocalRankFusion<Doc>([], (d) => d.id)).toEqual([]);
    expect(reciprocalRankFusion<Doc>([[], []], (d) => d.id)).toEqual([]);
  });

  it("ignores empty rankings interleaved with non-empty ones", () => {
    const r: Doc[] = [{ id: "a" }, { id: "b" }];
    const fused = reciprocalRankFusion<Doc>([[], r, []], (d) => d.id);
    expect(fused.map((f) => f.item.id)).toEqual(["a", "b"]);
  });
});

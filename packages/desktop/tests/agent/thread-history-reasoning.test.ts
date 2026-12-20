import { describe, it, expect } from "vitest";
import { mergeAdjacentReasoning } from "../../renderer/lib/agent/thread-history-adapter";

describe("mergeAdjacentReasoning", () => {
  it("fusionne 2 reasoning consécutives (texte joint)", () => {
    expect(
      mergeAdjacentReasoning([
        { type: "reasoning", text: "étape 1" },
        { type: "reasoning", text: "étape 2" },
        { type: "text", text: "réponse" },
      ]),
    ).toEqual([
      { type: "reasoning", text: "étape 1\n\nétape 2" },
      { type: "text", text: "réponse" },
    ]);
  });

  it("ne fusionne pas à travers un tool-call", () => {
    expect(
      mergeAdjacentReasoning([
        { type: "reasoning", text: "a" },
        { type: "tool-call" },
        { type: "reasoning", text: "b" },
      ]),
    ).toHaveLength(3);
  });

  it("déduplique une reasoning strictement identique répétée", () => {
    expect(
      mergeAdjacentReasoning([
        { type: "reasoning", text: "même" },
        { type: "reasoning", text: "même" },
      ]),
    ).toEqual([{ type: "reasoning", text: "même" }]);
  });

  it("liste vide / sans reasoning = identité", () => {
    expect(mergeAdjacentReasoning([])).toEqual([]);
    expect(mergeAdjacentReasoning([{ type: "text", text: "x" }])).toEqual([{ type: "text", text: "x" }]);
  });
});

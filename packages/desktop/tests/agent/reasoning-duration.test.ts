import { describe, it, expect } from "vitest";
import { formatReasoningDuration, readReasoningMs } from "../../renderer/lib/agent/reasoning-duration";

describe("formatReasoningDuration", () => {
  it("formate les secondes (< 60 s, arrondi)", () => {
    expect(formatReasoningDuration(6000)).toBe("6 s");
    expect(formatReasoningDuration(6400)).toBe("6 s");
    expect(formatReasoningDuration(6600)).toBe("7 s");
  });

  it("arrondit au minimum à 1 s une durée non nulle sous la seconde", () => {
    expect(formatReasoningDuration(300)).toBe("1 s");
  });

  it("formate les minutes", () => {
    expect(formatReasoningDuration(60_000)).toBe("1 min");
    expect(formatReasoningDuration(65_000)).toBe("1 min 5 s");
    expect(formatReasoningDuration(125_000)).toBe("2 min 5 s");
  });
});

describe("readReasoningMs", () => {
  it("lit metadata.custom.reasoningMs quand présent et positif", () => {
    expect(readReasoningMs({ custom: { reasoningMs: 6000 } })).toBe(6000);
  });

  it("renvoie null si absent / nul / non numérique / metadata vide", () => {
    expect(readReasoningMs({ custom: { reasoningMs: 0 } })).toBeNull();
    expect(readReasoningMs({ custom: {} })).toBeNull();
    expect(readReasoningMs({ custom: { reasoningMs: "6000" } })).toBeNull();
    expect(readReasoningMs({})).toBeNull();
    expect(readReasoningMs(undefined)).toBeNull();
    expect(readReasoningMs(null)).toBeNull();
  });
});

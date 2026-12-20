import { describe, it, expect } from "vitest";
import {
  readContextTokens,
  latestContextTokens,
  contextPercent,
} from "../../renderer/lib/agent/context-usage";
import { formatCtxK } from "../../renderer/lib/context-length-stops";

describe("readContextTokens", () => {
  it("lit metadata.custom.contextTokens positif", () => {
    expect(readContextTokens({ custom: { contextTokens: 1540 } })).toBe(1540);
  });
  it("null si absent / nul / non numérique / vide", () => {
    expect(readContextTokens({ custom: { contextTokens: 0 } })).toBeNull();
    expect(readContextTokens({ custom: {} })).toBeNull();
    expect(readContextTokens({ custom: { contextTokens: "x" } })).toBeNull();
    expect(readContextTokens({})).toBeNull();
    expect(readContextTokens(undefined)).toBeNull();
  });
});

describe("latestContextTokens", () => {
  it("prend le DERNIER message assistant porteur de contextTokens", () => {
    const msgs = [
      { role: "user", metadata: {} },
      { role: "assistant", metadata: { custom: { contextTokens: 800 } } },
      { role: "user", metadata: {} },
      { role: "assistant", metadata: { custom: { contextTokens: 1540 } } },
    ];
    expect(latestContextTokens(msgs)).toBe(1540);
  });
  it("ignore les messages user et les assistants sans usage", () => {
    const msgs = [
      { role: "assistant", metadata: { custom: { contextTokens: 800 } } },
      { role: "assistant", metadata: { custom: {} } }, // en cours de stream, pas encore d'usage
    ];
    expect(latestContextTokens(msgs)).toBe(800);
  });
  it("null si aucun usage", () => {
    expect(latestContextTokens([{ role: "user", metadata: {} }])).toBeNull();
    expect(latestContextTokens([])).toBeNull();
  });
});

describe("formatCtxK (seul formatage des tokens, base 1024)", () => {
  it("brut sous 1024, en k au-dessus, comme les en-têtes et le curseur", () => {
    expect(formatCtxK(512)).toBe("512");
    expect(formatCtxK(1540)).toBe("1.5k");
    expect(formatCtxK(8192)).toBe("8k");
    expect(formatCtxK(16384)).toBe("16k");
    expect(formatCtxK(262144)).toBe("256k");
  });
});

describe("contextPercent", () => {
  it("arrondit, borne à 100", () => {
    expect(contextPercent(1540, 8192)).toBe(19);
    expect(contextPercent(0, 8192)).toBe(0);
    expect(contextPercent(9000, 8192)).toBe(100);
    expect(contextPercent(100, 0)).toBe(0);
  });
});

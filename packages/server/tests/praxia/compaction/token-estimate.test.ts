import { describe, it, expect } from "vitest";
import {
  estimateTokens,
  estimateMessageTokens,
  estimateMessagesTokens,
} from "../../../src/api/v1/praxia/agent/compaction/token-estimate.js";

describe("token-estimate", () => {
  it("estime ~1 token pour 4 caractères", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcdefgh")).toBe(2);
  });

  it("arrondit au token supérieur (jamais sous-estimer)", () => {
    expect(estimateTokens("abcde")).toBe(2); // 5/4 -> 2
  });

  it("compte le rôle + un petit overhead par message", () => {
    const t = estimateMessageTokens({ role: "user", content: "abcd" });
    expect(t).toBeGreaterThanOrEqual(estimateTokens("abcd"));
  });

  it("somme une liste de messages", () => {
    const ms = [
      { role: "user", content: "abcd" },
      { role: "assistant", content: "abcd" },
    ];
    expect(estimateMessagesTokens(ms)).toBe(
      estimateMessageTokens(ms[0]!) + estimateMessageTokens(ms[1]!),
    );
  });
});

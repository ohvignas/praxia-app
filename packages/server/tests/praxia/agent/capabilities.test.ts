import { describe, it, expect } from "vitest";
import { readCapabilities } from "../../../src/api/v1/praxia/agent/capabilities";

describe("readCapabilities", () => {
  it("objet vide → tout false/null", () => {
    expect(readCapabilities({})).toEqual({
      webSearch: false,
      deepResearch: false,
      agentId: null,
      competenceId: null,
    });
  });

  it("entrée non-objet (undefined, null, string, number) → tout false/null", () => {
    const expected = { webSearch: false, deepResearch: false, agentId: null, competenceId: null };
    expect(readCapabilities(undefined)).toEqual(expected);
    expect(readCapabilities(null)).toEqual(expected);
    expect(readCapabilities("garbage")).toEqual(expected);
    expect(readCapabilities(42)).toEqual(expected);
  });

  it("ignore les types invalides (flags non-bool, ids non-string)", () => {
    expect(readCapabilities({ webSearch: "true", deepResearch: 1, agentId: 7, competenceId: {} })).toEqual({
      webSearch: false,
      deepResearch: false,
      agentId: null,
      competenceId: null,
    });
  });

  it("lit les flags booléens et les ids string", () => {
    expect(
      readCapabilities({ webSearch: true, deepResearch: true, agentId: "a1", competenceId: "veille" }),
    ).toEqual({ webSearch: true, deepResearch: true, agentId: "a1", competenceId: "veille" });
  });
});

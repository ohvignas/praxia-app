import { describe, expect, it } from "vitest";
import { isLeakedTextToolCall, parseTextToolCall } from "../../../src/api/v1/praxia/agent/parse-text-tool-call.js";

describe("parseTextToolCall", () => {
  it("parse un appel d'outil JSON fuité (format parameters)", () => {
    const text =
      '{"name": "chercher_bibliotheque_juridique", "parameters": {"query": "Conditions de résiliation du bail commercial.", "limit": null}}';
    const parsed = parseTextToolCall(text);
    expect(parsed).toEqual({
      toolName: "chercher_bibliotheque_juridique",
      input: { query: "Conditions de résiliation du bail commercial." },
    });
  });

  it("parse le format arguments (OpenAI)", () => {
    const text =
      '{"name":"chercher_dossier","arguments":{"query":"Dupont","limit":5}}';
    expect(parseTextToolCall(text)).toEqual({
      toolName: "chercher_dossier",
      input: { query: "Dupont", limit: 5 },
    });
  });

  it("retourne null pour du texte normal", () => {
    expect(parseTextToolCall("Voici mon analyse juridique.")).toBeNull();
  });

  it("isLeakedTextToolCall détecte le JSON fuité", () => {
    expect(
      isLeakedTextToolCall(
        '{"name":"chercher_bibliotheque_juridique","parameters":{"query":"bail"}}',
      ),
    ).toBe(true);
    expect(isLeakedTextToolCall("Réponse en français.")).toBe(false);
  });
});

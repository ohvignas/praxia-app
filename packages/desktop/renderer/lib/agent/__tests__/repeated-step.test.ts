import { describe, it, expect } from "vitest";
import { isRepeatedStep } from "../repeated-step";

const hit = { documentId: "d1", sourceLabel: "lettre.txt", pageRange: "2", snippet: "x" };
const call = (id: string, result: unknown, toolName = "chercher_dans_ce_dossier") => ({
  type: "tool-call",
  toolCallId: id,
  toolName,
  result,
});

describe("isRepeatedStep (UX-19)", () => {
  it("deuxième étape identique à la précédente : masquée ; la première reste", () => {
    const content = [call("a", { count: 2, results: [hit] }), call("b", { count: 2, results: [hit] })];
    expect(isRepeatedStep(content, "a")).toBe(false);
    expect(isRepeatedStep(content, "b")).toBe(true);
  });

  it("résultat différent ou outil différent : les deux restent", () => {
    expect(isRepeatedStep([call("a", { count: 1 }), call("b", { count: 2 })], "b")).toBe(false);
    expect(isRepeatedStep([call("a", { found: true }, "lire_piece"), call("b", { found: true })], "b")).toBe(false);
  });

  it("un texte entre les deux interrompt la répétition ; une réflexion non", () => {
    const r = { count: 1 };
    expect(isRepeatedStep([call("a", r), { type: "text" }, call("b", r)], "b")).toBe(false);
    expect(isRepeatedStep([call("a", r), { type: "reasoning" }, call("b", r)], "b")).toBe(true);
  });

  it("étape encore en cours (sans résultat) : jamais masquée", () => {
    expect(isRepeatedStep([call("a", { count: 1 }), call("b", undefined)], "b")).toBe(false);
  });
});

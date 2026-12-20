import { describe, it, expect } from "vitest";
import { buildSourceIndex, maskCitations, CITATION_MASK } from "../../../src/api/v1/praxia/agent/citation-guard";
import { joined, partChunks, runStream, splits } from "./citation-stream-helpers";

/**
 * N6 : un adjectif « constant » dans une source, même près d'un mot de juridiction, ne valide pas
 * « l'arrêt Constant ». Le nom doit figurer capitalisé : « arrêt Constant » ou « Constant c/ … ».
 */
const mask = (text: string, ...sources: string[]) => maskCitations(text, buildSourceIndex(sources)).text;
const ANSWER = "Voir l'arrêt Constant sur ce point.";

describe("N6 : nom d'arrêt validé seulement s'il figure capitalisé dans la source", () => {
  it("« La Cour de cassation retient un salaire constant. » : masqué", () => {
    expect(mask(ANSWER, "La Cour de cassation retient un salaire constant.")).toContain(CITATION_MASK);
  });
  it("« Cass. soc. : le montant demeure constant… » : masqué", () => {
    expect(mask(ANSWER, "Cass. soc. : le montant demeure constant dans le temps")).toContain(CITATION_MASK);
  });
  it("source avec le nom capitalisé : « arrêt Constant » ou « Constant c/ » : non masqué", () => {
    expect(mask(ANSWER, "Cass. soc., arrêt Constant, rendu")).toBe(ANSWER);
    expect(mask(ANSWER, "Constant c/ Dupont, Cass. soc.")).toBe(ANSWER);
    expect(mask(ANSWER, "Cass. soc., Constant contre Dupont")).toBe(ANSWER);
  });
  it("en flux, plusieurs découpages : masqué avec la source trompeuse", async () => {
    const sources = { results: [{ snippet: "La Cour de cassation retient un salaire constant." }] };
    for (const pieces of splits(ANSWER)) {
      const out = await runStream(
        [
          { type: "tool-input-available", toolCallId: "r", toolName: "chercher_bibliotheque_juridique", input: {} },
          { type: "tool-output-available", toolCallId: "r", output: sources },
          ...partChunks("text", pieces),
        ] as never,
      );
      expect(JSON.stringify(out)).not.toMatch(/Constant/);
      expect(joined(out, "text")).toContain(CITATION_MASK);
    }
  });
});

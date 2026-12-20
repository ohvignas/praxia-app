import { describe, it, expect } from "vitest";
import { buildSourceIndex, maskCitations, CITATION_MASK } from "../../../src/api/v1/praxia/agent/citation-guard";
import { joined, partChunks, runStream, splits } from "./citation-stream-helpers";

/** N8 : « 3 864 € » est vérifié par une source « 3 864,00 € » (et inversement) : décimales nulles normalisées. */
const mask = (text: string, ...sources: string[]) => maskCitations(text, buildSourceIndex(sources)).text;

describe("N8 : décimales nulles", () => {
  it("3 864 € vs source 3 864,00 € : non masqué", () => {
    expect(mask("Indemnité de 3 864 €.", "Montant 3 864,00 €")).toBe("Indemnité de 3 864 €.");
  });
  it("3 864,00 € vs source 3 864 € : non masqué", () => {
    expect(mask("Indemnité de 3 864,00 €.", "Montant 3 864 €")).toBe("Indemnité de 3 864,00 €.");
  });
  it("3 864,50 € vs source 3864.5 euros : non masqué", () => {
    expect(mask("Indemnité de 3 864,50 €.", "Montant 3864.5 euros")).toBe("Indemnité de 3 864,50 €.");
  });
  it("12,50 % vs source 12,5 % : non masqué", () => {
    expect(mask("Taux de 12,50 %.", "Taux de 12,5 %")).toBe("Taux de 12,50 %.");
  });
  it("un montant réellement différent reste masqué", () => {
    expect(mask("Indemnité de 3 864 €.", "Montant 3 865,00 €")).toContain(CITATION_MASK);
  });
  it("en flux, plusieurs découpages", async () => {
    const text = "Indemnité de 3 864 € selon le barème. Fin.";
    for (const pieces of splits(text)) {
      const out = await runStream(
        [
          { type: "tool-input-available", toolCallId: "r", toolName: "chercher_bibliotheque_juridique", input: {} },
          { type: "tool-output-available", toolCallId: "r", output: { snippet: "Montant 3 864,00 € brut" } },
          ...partChunks("text", pieces),
        ] as never,
      );
      expect(joined(out, "text")).toBe(text);
    }
  });
});

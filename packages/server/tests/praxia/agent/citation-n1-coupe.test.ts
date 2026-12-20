import { describe, it, expect } from "vitest";
import { buildSourceIndex, maskCitations } from "../../../src/api/v1/praxia/agent/citation-guard";
import { joined, partChunks, runStream, splits, type Kind } from "./citation-stream-helpers";

/**
 * N1 : au-delà de 600 caractères sans fin de phrase, la coupe ne doit jamais tomber au milieu d'un
 * élément. Repro de la relecture : un élément placé autour du plafond.
 */
const ELEMENTS: Array<[string, RegExp]> = [
  ["art. L. 9999-1", /9999/],
  ["vingt-cinq pour cent", /vingt|cinq pour/],
  ["3 864 €", /864/],
  ["Cass. soc., 12 mars 2020", /12 mars|2020/],
];
const idx = buildSourceIndex([]);

describe("N1 : coupe au plafond de retenue", () => {
  for (const kind of ["text", "reasoning"] as Kind[]) {
    for (const [element, raw] of ELEMENTS) {
      it(`${kind} : « ${element} » autour du plafond`, async () => {
        for (const pos of [575, 585, 592, 596, 598, 600, 603, 610]) {
          const text = `${"m ".repeat(Math.floor(pos / 2))}${element} suite sans point ${"x ".repeat(300)}. Fin.`;
          const expected = maskCitations(text, idx).text;
          expect(expected).not.toMatch(raw);
          for (const pieces of splits(text)) {
            const out = await runStream(partChunks(kind, pieces));
            expect(JSON.stringify(out), `pos ${pos}`).not.toMatch(raw);
            expect(joined(out, kind), `pos ${pos}`).toBe(expected);
          }
        }
      });
    }
  }

  it("repro exacte du rapport (mot par mot et par 7 caractères)", async () => {
    const text = `${"mot ".repeat(146)}vingt-cinq pour cent suite sans point ${"x ".repeat(400)}. Fin.`;
    for (const pieces of [splits(text)[2]!, splits(text)[3]!]) {
      const out = await runStream(partChunks("text", pieces));
      expect(JSON.stringify(out)).not.toMatch(/vingt|cinq pour/);
    }
  });
});

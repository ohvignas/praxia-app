import { describe, it, expect } from "vitest";
import { buildSourceIndex, maskCitations } from "../../../src/api/v1/praxia/agent/citation-guard";
import { joined, partChunks, runStream, splits, type Kind } from "./citation-stream-helpers";

/**
 * Abréviations et points suivis d'un chiffre ou d'une minuscule (« Sect. 12 mars 2020 », « n°. ») :
 * la libération par paragraphe ne coupe jamais là ; la sortie reste celle du texte entier.
 */
const idx = buildSourceIndex([]);

describe("B : points internes, jamais une frontière", () => {
  const cases: Array<[string, RegExp]> = [
    ["Voir Cass. crim., Sect. 12 mars 2020, sur ce point. Fin de la réponse.", /12 mars|2020/],
    ["Voir Cass. soc., 12 mars 2020, n°. 18-12.345 sur ce point. Fin de la réponse.", /18-12|12 mars/],
    ["Voir CE, Sect. 22 avril 1980, sur ce point. Fin de la réponse.", /1980|22 avril/],
  ];
  for (const kind of ["text", "reasoning"] as Kind[]) {
    for (const [text, raw] of cases) {
      it(`${kind} : ${text.slice(0, 45)}`, async () => {
        const expected = maskCitations(text, idx).text;
        expect(expected).not.toMatch(raw);
        for (const pieces of splits(text)) {
          const out = await runStream(partChunks(kind, pieces));
          expect(JSON.stringify(out)).not.toMatch(raw);
          expect(joined(out, kind)).toBe(expected);
        }
      });
    }
  }
});

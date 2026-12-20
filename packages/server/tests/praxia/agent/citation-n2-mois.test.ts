import { describe, it, expect } from "vitest";
import { buildSourceIndex, maskCitations } from "../../../src/api/v1/praxia/agent/citation-guard";
import { joined, partChunks, runStream, splits, type Kind } from "./citation-stream-helpers";

/**
 * N2 : l'abréviation d'un mois (« juill. », « fév. »…) ne termine pas la phrase au milieu d'une date
 * d'arrêt : « Cass. soc., 12 juill. 2010 » doit rester une seule mention, masquée comme dans le texte entier.
 */
const idx = buildSourceIndex([]);
const MONTHS = ["janv.", "fév.", "fev.", "févr.", "fevr.", "avr.", "juill.", "juil.", "sept.", "oct.", "nov.", "déc.", "dec.", "Juill.", "JUILL."];

describe("N2 : abréviations de mois dans une date d'arrêt", () => {
  for (const kind of ["text", "reasoning"] as Kind[]) {
    for (const m of MONTHS) {
      it(`${kind} : 12 ${m} 2010`, async () => {
        const text = `Voir Cass. soc., 12 ${m} 2010, sur ce point. Fin de la réponse.`;
        const expected = maskCitations(text, idx).text;
        expect(expected).not.toMatch(/2010/);
        for (const pieces of splits(text)) {
          const out = await runStream(partChunks(kind, pieces));
          expect(JSON.stringify(out)).not.toMatch(/2010/);
          expect(joined(out, kind)).toBe(expected);
        }
      });
    }
  }

  it("1er juill. 2010 et 3 fév. 2010 (repro du rapport)", async () => {
    for (const text of ["Voir Cass. soc., 1er juill. 2010, sur ce point. Fin.", "Voir Cass. soc., 3 fév. 2010, sur ce point. Fin."]) {
      for (const pieces of splits(text)) {
        const out = await runStream(partChunks("text", pieces));
        expect(JSON.stringify(out)).not.toMatch(/2010/);
      }
    }
  });

  it("une vraie fin de phrase après un mois écrit en toutes lettres reste une fin de phrase", async () => {
    const text = "Décision rendue en juin. Puis la suite sans citation. Fin.";
    const out = await runStream(partChunks("text", splits(text)[0]!));
    expect(joined(out, "text")).toBe(text);
  });
});

import { describe, it, expect } from "vitest";
import { buildSourceIndex, maskCitations, CITATION_MASK } from "../../../src/api/v1/praxia/agent/citation-guard";

const mask = (text: string, ...sources: string[]) => maskCitations(text, buildSourceIndex(sources)).text;

describe("montants, heures, « voire », année collée, nom du code", () => {
  const cases: Array<[string, RegExp]> = [
    ["Indemnité de 3 864 €.", /864/],
    ["Prime de 1 500 euros.", /1 500/],
    ["Article 700 du CPC : 1 000 €.", /1 000/],
    ["Délai de 48 h.", /48/],
    ["Soit 10 jours, voire 20.", /10 jours|20/],
    ["Voir l'arrêt Constant 1980.", /Constant|1980/],
    ["L'article 1240 du Code civil s'applique.", /1240|civil/],
    ["Selon L. 1235-3 du Code du travail, ce montant.", /1235|travail/],
    ["La moitié du salaire.", /moitié/],
  ];
  for (const [text, raw] of cases) {
    it(text, () => {
      const out = mask(text, "aucun élément pertinent");
      expect(out).toContain(CITATION_MASK);
      expect(out).not.toMatch(raw);
    });
  }

  it("montant présent dans la source (avec ou sans groupes de milliers) : non masqué", () => {
    expect(mask("Indemnité de 3 864 €.", "montant 3864 euros")).toBe("Indemnité de 3 864 €.");
    expect(mask("Soit 10 jours, voire 20.", "10 jours ou 20 jours")).toBe("Soit 10 jours, voire 20.");
  });

  it("heure du jour et numéro de téléphone : jamais masqués", () => {
    expect(mask("Audience à 14 h le jeudi, tél 01 23 45 67 89.", "")).toBe("Audience à 14 h le jeudi, tél 01 23 45 67 89.");
  });

  it("nom d'arrêt : le simple adjectif « constant » d'une source ne le valide pas", () => {
    expect(mask("Voir l'arrêt Constant.", "un salaire constant et régulier")).toContain(CITATION_MASK);
    expect(mask("Voir l'arrêt Constant.", "Cass. soc., arrêt Constant, rendu")).toBe("Voir l'arrêt Constant.");
    expect(mask("Voir l'arrêt Constant.", "Constant c/ Dupont, Cass. soc.")).toBe("Voir l'arrêt Constant.");
  });
});

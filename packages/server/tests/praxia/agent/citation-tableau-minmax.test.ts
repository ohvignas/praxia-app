/**
 * Garde des citations, tableaux LEGI : une fourchette « entre A et B » (ou « de A à B ») ancrée sur une ligne
 * du barème doit donner A = la plus petite et B = la plus grande valeur de cette ligne dans son unité.
 * Sinon (inversion « entre 5 et 3 mois » pour 4 ans), la fourchette est masquée.
 */
import { describe, expect, it } from "vitest";
import { buildSourceIndex, CITATION_MASK, maskCitations, type SourceText } from "../../../src/api/v1/praxia/agent/citation-guard";
import { createCitationSources, toolProof } from "../../../src/api/v1/praxia/agent/citation-sources";

const A = "Ancienneté du salarié dans l'entreprise (en années complètes)";
const MIN = "Indemnité minimale (en mois de salaire brut)";
const MAX = "Indemnité maximale (en mois de salaire brut)";
const row = (anc: string, min: string, max: string) => `${A} : ${anc} ; ${MIN} : ${min} ; ${MAX} : ${max}.`;

const BODY = [
  "Si le licenciement survient pour une cause qui n'est pas réelle et sérieuse, le juge octroie une indemnité dont le montant est compris entre les montants minimaux et maximaux fixés dans le tableau ci-dessous.",
  `${A} ; ${MIN} ; ${MAX}.`,
  row("0", "Sans objet", "1"),
  row("1", "1", "2"),
  row("2", "2", "3,5"),
  row("4", "3", "5"),
  row("9", "3", "9"),
  row("10", "3", "10"),
].join("\n");

const lu = (): SourceText => ({ scope: ["L1235-3"], text: BODY });
const masked = (answer: string, question = "") => maskCitations(answer, buildSourceIndex([lu()], question)).text;

describe("tableau LEGI : fourchette = minimum puis maximum de la ligne", () => {
  it("F5 : « entre 5 et 3 mois » pour 4 ans (inversion) : masqué", () => {
    const a = "Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité est comprise entre 5 et 3 mois.";
    const out = masked(a);
    expect(out).toContain(CITATION_MASK);
    expect(out).not.toMatch(/5 et 3 mois/);
  });

  it("« de 5 à 3 mois » pour 4 ans : masqué", () => {
    const a = "Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité va de 5 à 3 mois.";
    expect(masked(a)).not.toMatch(/5 à 3 mois/);
  });

  it("« entre 5 mois et 3 mois » (deux chiffres) pour 4 ans : masqué", () => {
    const a = "Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité est comprise entre 5 mois et 3 mois.";
    const out = masked(a);
    expect(out).toContain(CITATION_MASK);
    expect(out).not.toMatch(/5 mois et 3 mois/);
  });

  it("inversion avec l'ancienneté venue de la question : masqué", () => {
    const a = "Selon l'article L. 1235-3, l'indemnité est comprise entre 5 et 3 mois.";
    expect(masked(a, "Mon client a 4 ans d'ancienneté.")).not.toMatch(/5 et 3 mois/);
  });

  it("ligne des 10 ans, inversion « entre 10 et 3 mois » : masqué", () => {
    const a = "Selon l'article L. 1235-3, pour 10 ans d'ancienneté l'indemnité est comprise entre 10 et 3 mois.";
    expect(masked(a)).not.toMatch(/10 et 3 mois/);
  });
});

describe("tableau LEGI : les fourchettes justes restent en clair", () => {
  const clairs = [
    "Selon l'article L. 1235-3, l'indemnité est comprise entre 3 et 5 mois de salaire pour 4 ans d'ancienneté.",
    "Selon l'article L. 1235-3 du Code du travail, pour 4 ans d'ancienneté l'indemnité est comprise entre 3 et 5 mois de salaire brut.",
    "Pour 4 ans d'ancienneté, l'article L. 1235-3 fixe un minimum de 3 mois et un maximum de 5 mois.",
    "Selon l'article L. 1235-3 du Code du travail, pour 10 ans d'ancienneté l'indemnité est comprise entre 3 et 10 mois de salaire brut.",
    "Pour 4 ans d'ancienneté l'indemnité est comprise entre 3 et 5 mois (article L. 1235-3).",
    "D'après l'art. L. 1235-3, pour 4 ans d'ancienneté l'indemnité est comprise entre 3 et 5 mois.",
    "Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité est comprise entre 3 mois et 5 mois.",
    "Selon l'article L. 1235-3, pour 2 ans d'ancienneté, l'indemnité va de 2 à 3,5 mois.",
  ];
  for (const a of clairs) {
    it(a, () => {
      expect(masked(a)).toBe(a);
    });
  }

  it("ancienneté venue de la question, fourchette juste : en clair", () => {
    const a = "Selon l'article L. 1235-3, l'indemnité est comprise entre 3 et 5 mois.";
    expect(masked(a, "Mon client a 4 ans d'ancienneté.")).toBe(a);
  });
});

describe("tableau LEGI : inversion par le vrai circuit lire_article", () => {
  const output = {
    id: "dila-legi-LEGIARTI000000000001",
    citation: "Code du travail, art. L1235-3",
    title: "Article L1235-3",
    text: BODY,
    truncated: false,
  };
  const guard = (answer: string, question = "") => {
    const src = createCitationSources(question);
    src.addProof(toolProof(output, { id: output.id }, "lire_article"));
    return maskCitations(answer, src.index()).text;
  };

  it("« entre 5 et 3 mois » pour 4 ans : masqué", () => {
    const a = "Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité est comprise entre 5 et 3 mois.";
    expect(guard(a)).not.toMatch(/5 et 3 mois/);
  });

  it("« entre 3 et 5 mois » pour 4 ans : en clair", () => {
    const a = "Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité est comprise entre 3 et 5 mois.";
    expect(guard(a)).toBe(a);
  });
});

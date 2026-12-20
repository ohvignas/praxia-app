/**
 * Garde des citations, tableaux LEGI : la règle lexicale « ancienneté … de N mois » ne masque pas quand le
 * « de » ouvre une fourchette « de A à B » de même unité et que l'ancienneté est donnée en ans juste avant
 * (« pour 4 ans d'ancienneté l'indemnité va de 3 à 5 mois »). La fourchette reste vérifiée contre la ligne.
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

describe("ancienneté en ans puis « de A à B » : en clair si la ligne couvre", () => {
  const clairs = [
    "Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité va de 3 à 5 mois.",
    "Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité va de 3 mois à 5 mois.",
    "Selon l'article L. 1235-3, pour 2 ans d'ancienneté l'indemnité va de 2 à 3,5 mois.",
    "Selon l'article L. 1235-3, pour 10 ans d'ancienneté le juge accorde de 3 à 10 mois.",
  ];
  for (const a of clairs) {
    it(a, () => {
      expect(masked(a)).toBe(a);
    });
  }
});

describe("ancienneté … de N : reste masqué", () => {
  const masques: Array<[string, RegExp]> = [
    ["Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité va de 5 à 3 mois.", /5 à 3 mois/],
    ["Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité va de 3 à 11 mois.", /3 à 11 mois/],
    ["Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité va de 3 à 5 jours.", /3 à 5 jours/],
    ["Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité va de 3 ou 5 mois.", /3 ou 5 mois/],
    ["Selon l'article L. 1235-3, pour une ancienneté de 2 mois, de 2 à 3,5 mois.", /2 à 3,5 mois/],
    ["Selon l'article L. 1235-3, l'ancienneté de 2 mois donne de 2 à 3,5 mois.", /2 à 3,5 mois/],
    ["Selon l'article L. 1235-3, pour une ancienneté de 2 à 3 mois l'indemnité va de 2 à 3,5 mois.", /2 à 3,5 mois/],
    ["Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité ne va pas de 3 à 5 mois.", /3 à 5 mois/],
    ["Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité n'est jamais de 3 à 5 mois.", /3 à 5 mois/],
  ];
  for (const [a, re] of masques) {
    it(a, () => {
      const out = masked(a);
      expect(out).toContain(CITATION_MASK);
      expect(out).not.toMatch(re);
    });
  }
});

describe("même phrase par le vrai circuit lire_article", () => {
  const output = {
    id: "dila-legi-LEGIARTI000000000001",
    citation: "Code du travail, art. L1235-3",
    title: "Article L1235-3",
    text: BODY,
    truncated: false,
  };
  const guard = (answer: string) => {
    const src = createCitationSources("");
    src.addProof(toolProof(output, { id: output.id }, "lire_article"));
    return maskCitations(answer, src.index()).text;
  };

  it("« va de 3 à 5 mois » pour 4 ans : en clair", () => {
    const a = "Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité va de 3 à 5 mois.";
    expect(guard(a)).toBe(a);
  });

  it("« va de 5 à 3 mois » pour 4 ans : masqué", () => {
    const a = "Selon l'article L. 1235-3, pour 4 ans d'ancienneté l'indemnité va de 5 à 3 mois.";
    expect(guard(a)).not.toMatch(/5 à 3 mois/);
  });
});

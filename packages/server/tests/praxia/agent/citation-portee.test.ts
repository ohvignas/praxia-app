/**
 * Portée d'un article lu : un chiffre n'est prouvé que si la MÊME phrase cite l'article (pas d'héritage d'une
 * phrase précédente). Les tournures « L'article X fixe le barème. Le préavis est de 2 mois. » attribuent une
 * valeur du barème à un autre sujet : elles restent masquées. Le prompt demande de citer l'article dans
 * chaque phrase chiffrée. Barème fictif de même forme que L1235-3.
 */
import { describe, expect, it } from "vitest";
import { buildSourceIndex, maskCitations, type SourceText } from "../../../src/api/v1/praxia/agent/citation-guard";

const A = "Ancienneté du salarié dans l'entreprise (en années complètes)";
const MIN = "Indemnité minimale (en mois de salaire brut)";
const MAX = "Indemnité maximale (en mois de salaire brut)";
const row = (anc: string, min: string, max: string) => `${A} : ${anc} ; ${MIN} : ${min} ; ${MAX} : ${max}.`;
const BODY = [
  "Si le licenciement survient pour une cause qui n'est pas réelle et sérieuse, le juge octroie une indemnité dont le montant est compris entre les montants minimaux et maximaux fixés dans le tableau ci-dessous.",
  `${A} ; ${MIN} ; ${MAX}.`,
  row("0", "Sans objet", "1"), row("1", "1", "2"), row("2", "2", "3,5"), row("4", "3", "5"),
  row("6", "3", "7"), row("9", "3", "11"), row("12", "4", "12,5"),
  "Les indemnités sont cumulables avec celles prévues à l'article L. 1234-9.",
].join("\n");
const lu = (text = BODY, scope = ["L1235-3"]): SourceText => ({ scope, text });
const P1 =
  "Lorsque le licenciement n'est pas motivé par une faute grave, le salarié a droit à un préavis de 1 mois entre 6 mois et 2 ans d'ancienneté, et à un préavis de 2 mois au-delà de 2 ans.";
const L1 = lu(P1, ["L1234-1"]);
const SA = "Durée (en années)";
const PL = "Plafond (en mois)";
const PC = "Plancher (en mois)";
const prow = (a: string, b: string, c: string) => `${SA} : ${a} ; ${PC} : ${b} ; ${PL} : ${c}.`;
const PLAF = lu([`${SA} ; ${PC} ; ${PL}.`, prow("2", "2", "3,5"), prow("4", "3", "5")].join("\n"));
const guard = (answer: string, sources: SourceText[] = [lu()], q = "") => maskCitations(answer, buildSourceIndex(sources, q)).text;

describe("portée de l'article lu : la phrase elle-même", () => {
  it("phrase de Reprise SANS citation dans la phrase chiffrée : masquée", () => {
    const a = "Selon l'article L. 1235-3 du Code du travail, voici le barème. Pour 4 ans d'ancienneté l'indemnité est comprise entre 3 et 5 mois.";
    expect(guard(a)).not.toMatch(/3 et 5 mois/);
  });

  it("même phrase AVEC citation : en clair", () => {
    const a = "Selon l'article L. 1235-3 du Code du travail, pour 4 ans d'ancienneté l'indemnité est comprise entre 3 et 5 mois.";
    expect(guard(a)).toBe(a);
  });

  it("H11 « l'art. L. 1235-3 » : l'apostrophe ne coupe pas la phrase, en clair", () => {
    const a = "Selon l'art. L. 1235-3, pour 4 ans d'ancienneté, de 3 à 5 mois.";
    expect(guard(a)).toBe(a);
  });

  it("« l'art. » : un chiffre étranger à la ligne reste masqué", () => {
    const a = "Selon l'art. L. 1235-3, pour 4 ans d'ancienneté, de 3 à 11 mois.";
    expect(guard(a)).not.toMatch(/11 mois/);
  });

  const H: Array<[string, string, SourceText[]?, string?]> = [
    ["H1", "L'article L. 1235-3 fixe le barème des indemnités. Le préavis est de 2 mois."],
    ["H3", "Pour 4 ans d'ancienneté, l'article L. 1235-3 prévoit de 3 à 5 mois. La période d'essai était de 3 mois."],
    ["H3b", "L'article L. 1235-3 s'applique. La période d'essai était de 3 mois.", [lu()], "mon client a 4 ans d'ancienneté"],
    ["H4", "L'article L. 1235-3 s'applique. Le délai pour contester est de 1 an."],
    ["H4b", "L'article L. 1235-3 s'applique. Le délai est de 1 an, et le préavis de 2 mois."],
    ["H4c", "L'article L. 1235-3 s'applique. Après 1 an, le préavis est de 1 mois."],
    ["H5d", "L'article L. 1235-3 s'applique. Le préavis est de 7 mois."],
    ["H12c", "L'article L. 1235-3 s'applique. Le délai est de 1 an et 2 mois."],
    ["H12d", "L'article L. 1235-3 s'applique. Le préavis est de 2 mois. L'essai est de 11 mois."],
    ["H7b", "Points clés :\n- l'article L. 1235-3 fixe le barème ;\n- préavis : 2 mois ;\n- période d'essai : 3 mois."],
    ["H7c", "- Article L. 1235-3 : barème\n- Préavis : 2 mois"],
    ["H8c", "## Article L. 1235-3\nLe préavis est de 2 mois."],
    ["H9b", "L'article L. 1235-3 dispose : « le juge octroie une indemnité ». Le préavis est de 2 mois."],
    ["H9d", "Indemnité[^1].\n[^1]: article L. 1235-3. Le préavis est de 2 mois."],
    ["H9e", "Le barème s'applique (cf. article L. 1235-3). Le préavis est de 2 mois."],
    ["H10b", "L'article L. 1235-3 fixe le barème. Selon ce texte, le préavis est de 2 mois."],
    ["H10d", "Le préavis relève de l'article L. 1234-1, l'indemnité de l'article L. 1235-3. Le préavis est donc de 2 mois.", [lu(), L1]],
    ["H11f", "Art. L. 1235-3 : barème. Préavis : 2 mois."],
  ];
  const I = "L'article L. 1235-3 fixe le barème. ";
  const P: Array<[string, string, SourceText[]?]> = [
    ["P1", `${I}Après 2 ans d'ancienneté, le préavis est de 2 mois de salaire.`],
    ["P1b", `${I}Après 2 ans, l'indemnité de préavis est de 2 mois.`],
    ["P1c", `${I}Après 2 ans, le salaire de base est maintenu 2 mois.`],
    ["P1d", `${I}Après 2 ans, le préavis minimal est de 2 mois.`],
    ["P1e", `${I}Après 1 an, la période d'essai maximale est de 2 mois.`],
    ["P1f", `${I}Pour 4 ans, l'indemnité de licenciement atteint 3 mois.`],
    ["P1g", `${I}Sur 2 ans, l'indemnité compensatrice de congés payés représente 2 mois.`],
    ["P1h", `${I}Après 1 an, le préavis est de 1 mois de salaire.`],
    ["P2", `${I}Après 2 ans, le retard reste minime : 2 mois.`],
    ["P2b", `${I}Après 1 an, pour minimiser le risque, le préavis est de 1 mois.`],
    ["P2c", `${I}La maxime veut qu'après 2 ans le préavis soit de 2 mois.`],
    ["P2d", `${I}Après 4 ans, le salarié sort indemne d'un essai de 3 mois.`],
    ["P2e", `${I}Après 2 ans, 2 mois de salaires restent dus au titre du préavis.`],
    ["P2f", `${I}Après 2 ans, Maximilien a un préavis de 2 mois.`],
    ["P2i", `${I}Dans un délai de 2 ans, l'indemnité est de 2 mois.`],
    ["P3e", `${I}Après 2 ans, le plafond de la sécurité sociale est dépassé de 3,5 mois.`, [PLAF]],
    ["P3f", `${I}Après 2 ans, le préavis a un plancher de 2 mois.`, [PLAF]],
  ];
  for (const [id, a, src, q] of [...H, ...P] as Array<[string, string, SourceText[]?, string?]>) {
    it(`${id} : chiffre d'une phrase qui ne cite pas l'article, masqué`, () => {
      expect(guard(a, src, q)).not.toBe(a);
    });
  }
});

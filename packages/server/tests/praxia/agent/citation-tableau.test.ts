/**
 * Tableaux LEGI linéarisés (une ligne = une phrase « En-tête : valeur ; En-tête : valeur. ») et garde des
 * citations. L'unité est dans l'en-tête, avant la valeur : « Indemnité minimale (en mois de salaire brut) : 3 ».
 * Un nombre vaut « N <unité> » si l'en-tête de son segment porte l'unité, et les valeurs d'une même ligne se
 * prouvent ensemble : « 4 ans » et « 3 à 5 mois » ; jamais « 4 ans » avec la borne d'une autre ligne.
 * Données fictives, même forme que le barème réel.
 */
import { describe, expect, it } from "vitest";
import { buildSourceIndex, CITATION_MASK, maskCitations, type SourceText } from "../../../src/api/v1/praxia/agent/citation-guard";
import { createCitationSources, toolProof } from "../../../src/api/v1/praxia/agent/citation-sources";

const A = "Ancienneté du salarié dans l'entreprise (en années complètes)";
const MIN = "Indemnité minimale (en mois de salaire brut)";
const MAX = "Indemnité maximale (en mois de salaire brut)";
const row = (anc: string, min: string, max: string) => `${A} : ${anc} ; ${MIN} : ${min} ; ${MAX} : ${max}.`;

// Barème fictif : 11 n'apparaît qu'à l'ancienneté 9 ; 4 ans → 3 à 5 mois.
const BODY = [
  "Si le licenciement survient pour une cause qui n'est pas réelle et sérieuse, le juge octroie une indemnité dont le montant est compris entre les montants minimaux et maximaux fixés dans le tableau ci-dessous.",
  `${A} ; ${MIN} ; ${MAX}.`,
  row("0", "Sans objet", "1"),
  row("1", "1", "2"),
  row("2", "2", "3,5"),
  row("4", "3", "5"),
  row("6", "3", "7"),
  row("9", "3", "11"),
  row("12", "4", "12,5"),
  "Les indemnités sont cumulables avec celles prévues à l'article L. 1234-9.",
].join("\n");

const lu = (text = BODY): SourceText => ({ scope: ["L1235-3"], text });
const masked = (answer: string, sources: SourceText[] = [lu()], question = "") =>
  maskCitations(answer, buildSourceIndex(sources, question)).text;

describe("tableau LEGI : unité dans l'en-tête", () => {
  it("« entre 3 et 5 mois pour 4 ans » : la ligne de l'ancienneté 4 prouve les deux chiffres", () => {
    const a = "Selon l'article L. 1235-3, l'indemnité est comprise entre 3 et 5 mois de salaire pour 4 ans d'ancienneté.";
    expect(masked(a)).toBe(a);
  });

  it("« 3 à 5 mois » pour « quatre ans » (nombre en lettres)", () => {
    const a = "L'article L. 1235-3 prévoit de 3 à 5 mois de salaire pour quatre ans d'ancienneté.";
    expect(masked(a)).toBe(a);
  });

  it("« entre 3 et 11 mois pour 4 ans » : 11 n'est pas prouvé par la ligne de l'ancienneté 9", () => {
    const a = "Selon l'article L. 1235-3, l'indemnité est comprise entre 3 et 11 mois de salaire pour 4 ans d'ancienneté.";
    const out = masked(a);
    expect(out).toContain(CITATION_MASK);
    expect(out).not.toMatch(/11/);
  });

  it("ancienneté citée d'abord, bornes séparées : la borne d'une autre ligne reste masquée", () => {
    const a = "Pour 4 ans d'ancienneté, l'article L. 1235-3 fixe un minimum de 3 mois et un maximum de 11 mois.";
    const out = masked(a);
    expect(out).not.toMatch(/11/);
  });

  it("ancienneté et bornes de la même ligne, séparées : en clair", () => {
    const a = "Pour 4 ans d'ancienneté, l'article L. 1235-3 fixe un minimum de 3 mois et un maximum de 5 mois.";
    expect(masked(a)).toBe(a);
  });

  it("chiffre inventé, absent de toute ligne : masqué", () => {
    const a = "Selon l'article L. 1235-3, l'indemnité est comprise entre 3 et 8 mois pour 4 ans d'ancienneté.";
    expect(masked(a)).not.toMatch(/8 mois/);
  });

  it("ancienneté absente du barème : masquée avec ses bornes", () => {
    const a = "Selon l'article L. 1235-3, pour 5 ans d'ancienneté, l'indemnité va de 3 à 5 mois.";
    const out = masked(a);
    expect(out).not.toMatch(/5 ans/);
  });

  it("décimale de l'en-tête : « 12,5 mois » pour 12 ans", () => {
    const a = "D'après l'article L. 1235-3, le plafond est de 12,5 mois pour 12 ans d'ancienneté.";
    expect(masked(a)).toBe(a);
  });

  it("une borne seule, commune à plusieurs lignes, reste prouvée", () => {
    const a = "L'article L. 1235-3 fixe un plancher de 3 mois.";
    expect(masked(a)).toBe(a);
  });

  it("la phrase doit citer l'article lu : sans citation, le chiffre du tableau reste masqué", () => {
    const a = "L'indemnité est comprise entre 3 et 5 mois pour 4 ans d'ancienneté.";
    expect(masked(a)).not.toMatch(/3 et 5 mois/);
  });

  it("la valeur d'un tableau n'est pas une preuve libre : un autre article cité ne la reçoit pas", () => {
    const a = "Selon l'article L. 1234-9, l'indemnité est comprise entre 3 et 5 mois pour 4 ans d'ancienneté.";
    const out = masked(a);
    expect(out).not.toMatch(/3 et 5 mois/);
    expect(out).not.toMatch(/L\. 1234-9/);
  });

  it("deux lignes fusionnées (point manquant) : l'en-tête répété ouvre une nouvelle ligne", () => {
    const merged = `${A} : 4 ; ${MIN} : 3 ; ${MAX} : 5 ; ${A} : 9 ; ${MIN} : 3 ; ${MAX} : 11.`;
    const a = "Selon l'article L. 1235-3, l'indemnité est comprise entre 3 et 11 mois pour 4 ans d'ancienneté.";
    expect(masked(a, [lu(merged)])).not.toMatch(/11/);
  });

  it("en-tête à deux unités : ambigu, la valeur ne prouve rien", () => {
    const t = `Durée (en jours par mois) : 3 ; Taux (en %) : 10.`;
    const a = "Selon l'article L. 1235-3, la durée est de 3 jours, au taux de 10 %.";
    const out = masked(a, [lu(t)]);
    expect(out).not.toMatch(/3 jours/);
  });

  it("prose hors tableau : « libellé : nombre » isolé ne devient pas une preuve", () => {
    const t = "Le délai (en mois) : 3 est mentionné ici.";
    const a = "Selon l'article L. 1235-3, le délai est de 3 mois.";
    expect(masked(a, [lu(t)])).not.toMatch(/3 mois/);
  });

  it("une redite du chiffre inventé ne fait pas gagner sa ligne", () => {
    const a = "Pour 4 ans d'ancienneté, l'article L. 1235-3 fixe un minimum de 3 mois, un maximum de 11 mois, soit 11 mois au plus.";
    const out = masked(a, [lu()], "licenciement après 4 ans d'ancienneté");
    expect(out).not.toMatch(/11/);
  });

  it("ancienneté prouvée par la question : elle ancre la ligne (« 3 et 11 mois » masqué)", () => {
    const a = "Selon l'article L. 1235-3, l'indemnité est comprise entre 3 et 11 mois pour 4 ans d'ancienneté.";
    const out = masked(a, [lu()], "mon client a 4 ans d'ancienneté");
    expect(out).not.toMatch(/11/);
    const ok = "Selon l'article L. 1235-3, l'indemnité est comprise entre 3 et 5 mois pour 4 ans d'ancienneté.";
    expect(masked(ok, [lu()], "mon client a 4 ans d'ancienneté")).toBe(ok);
  });

  it("ancienneté de la question absente du barème : la borne d'une ligne voisine reste masquée", () => {
    const a = "Selon l'article L. 1235-3, pour 5 ans, l'indemnité va de 3 à 7 mois.";
    const out = masked(a, [lu()], "salarié avec 5 ans d'ancienneté");
    expect(out).not.toMatch(/3 à 7 mois/);
  });

  it("nom commun dans l'en-tête (« heures supplémentaires ») : pas une unité", () => {
    const t = "Majoration des heures supplémentaires : 25 ; Seuil mensuel (en euros) : 100.";
    const a = "Selon l'article L. 1235-3, la majoration porte sur 25 heures.";
    expect(masked(a, [lu(t)])).not.toMatch(/25 heures/);
  });

  it("abréviation dans une cellule (« art. L. 1234-9 ») : la ligne coupée ne prouve rien de plus", () => {
    const t = `Renvoi : art. L. 1234-9 ; ${A} : 4 ; ${MAX} : 5.`;
    const a = "Selon l'article L. 1235-3, l'indemnité maximale est de 5 mois pour 4 ans d'ancienneté.";
    const out = masked(a, [lu(t)]);
    expect(out).not.toMatch(/5 mois/);
  });

  it("tableau dans une source libre (recherche) : pas de preuve de ligne", () => {
    const a = "Selon l'article L. 1235-3, l'indemnité est comprise entre 3 et 5 mois pour 4 ans d'ancienneté.";
    const out = masked(a, [`Code du travail, art. L1235-3\n${BODY}`]);
    expect(out).not.toMatch(/3 et 5 mois/);
  });
});

describe("tableau LEGI : ancres hors de la phrase et colonnes", () => {
  it("A2c : ancienneté dans la phrase précédente (« . ») : la borne d'une autre ligne reste masquée", () => {
    const a = "Votre client a 4 ans d'ancienneté. L'article L. 1235-3 prévoit un maximum de 11 mois.";
    expect(masked(a)).not.toMatch(/11 mois/);
    expect(masked(a, [lu()], "mon client a 4 ans d'ancienneté")).not.toMatch(/11 mois/);
  });

  it("A2d : ancienneté séparée par « ; » : la borne d'une autre ligne reste masquée", () => {
    const a = "Votre client a 4 ans d'ancienneté ; l'article L. 1235-3 prévoit un maximum de 11 mois.";
    expect(masked(a, [lu()], "mon client a 4 ans d'ancienneté")).not.toMatch(/11 mois/);
  });

  it("ancienneté de la question, réponse sans la rappeler, autre paragraphe : borne d'une autre ligne masquée", () => {
    const a = "Je reprends le barème.\n\nL'article L. 1235-3 prévoit un maximum de 11 mois.";
    expect(masked(a, [lu()], "mon client a 4 ans d'ancienneté")).not.toMatch(/11 mois/);
  });

  it("ancre hors de la phrase, borne de la même ligne : en clair", () => {
    const a = "Votre client a 4 ans d'ancienneté ; l'article L. 1235-3 prévoit un maximum de 5 mois.";
    expect(masked(a, [lu()], "mon client a 4 ans d'ancienneté")).toBe(a);
    const b = "Je reprends le barème.\n\nL'article L. 1235-3 prévoit un maximum de 5 mois.";
    expect(masked(b, [lu()], "mon client a 4 ans d'ancienneté")).toBe(b);
  });

  it("une phrase qui donne sa propre ancienneté n'hérite pas de celle du paragraphe", () => {
    const a =
      "Votre client a 4 ans d'ancienneté : selon l'article L. 1235-3, entre 3 et 5 mois. " +
      "À titre de comparaison, l'article L. 1235-3 prévoit entre 3 et 11 mois pour 9 ans d'ancienneté.";
    expect(masked(a, [lu()], "mon client a 4 ans d'ancienneté")).toBe(a);
  });

  it("A3c : « 2 mois d'ancienneté » ne se prouve pas par la colonne minimum en mois", () => {
    const a = "Selon l'article L. 1235-3, pour 2 mois d'ancienneté, l'indemnité va de 2 à 3,5 mois.";
    const out = masked(a);
    expect(out).not.toMatch(/2 mois d'ancienneté/);
    expect(out).not.toMatch(/3,5/);
  });

  it("A3d : même cas avec l'ancienneté en mois tirée de la question", () => {
    const a = "Selon l'article L. 1235-3, pour 2 mois d'ancienneté, l'indemnité va de 2 à 3,5 mois.";
    const out = masked(a, [lu()], "le salarié a 2 mois d'ancienneté");
    expect(out).not.toMatch(/3,5/);
  });

  it("« 2 ans d'ancienneté, de 2 à 3,5 mois » : colonnes justes, en clair", () => {
    const a = "Selon l'article L. 1235-3, pour 2 ans d'ancienneté, l'indemnité va de 2 à 3,5 mois.";
    expect(masked(a)).toBe(a);
  });

  // LIMITE ASSUMÉE : la colonne minimum/maximum n'est pas vérifiée. 5 mois est le maximum de la ligne des 4 ans :
  // le chiffre est vrai et sur la bonne ligne, l'inversion est une erreur de raisonnement, pas une invention.
  it("borne nommée dans la mauvaise colonne de la bonne ligne (« un minimum de 5 mois ») : en clair (limite)", () => {
    const a = "Pour 4 ans d'ancienneté, l'article L. 1235-3 fixe un minimum de 5 mois.";
    expect(masked(a)).toBe(a);
  });
});

describe("tableau LEGI : vrai circuit lire_article (toolProof, stripEcho)", () => {
  const SERVER_TEXT =
    "Si le licenciement d'un salarié survient pour une cause qui n'est pas réelle et sérieuse, le juge peut proposer la réintégration du salarié dans l'entreprise. " +
    "Si l'une ou l'autre des parties refuse cette réintégration, le juge octroie au salarié une indemnité à la charge de l'employeur, dont le montant est compris entre les montants minimaux et maximaux fixés dans le tableau ci-dessous. " +
    `${A} ; ${MIN} ; ${MAX}. ` +
    `${row("0", "Sans objet", "1")} ${row("1", "1", "2")} ${row("2", "2", "3,5")} ${row("4", "3", "5")} ${row("9", "3", "11")} ` +
    "Pour déterminer le montant de l'indemnité, le juge peut tenir compte des indemnités de licenciement versées à l'occasion de la rupture.";
  const output = {
    id: "dila-legi-LEGIARTI000000000001",
    legifranceId: "LEGIARTI000000000001",
    citation: "Code du travail, art. L1235-3",
    title: "Article L1235-3",
    versionDate: "2017-09-24",
    text: SERVER_TEXT,
    truncated: false,
  };
  const guard = (answer: string, question = "") => {
    const src = createCitationSources(question);
    src.addProof(toolProof(output, { id: output.id }, "lire_article"));
    return maskCitations(answer, src.index()).text;
  };

  it("« entre 3 et 5 mois pour 4 ans » : en clair", () => {
    const a = "Selon l'article L. 1235-3 du Code du travail, l'indemnité est comprise entre 3 et 5 mois de salaire pour 4 ans d'ancienneté.";
    expect(guard(a)).toBe(a);
  });

  it("« entre 3 et 11 mois pour 4 ans » : 11 masqué", () => {
    const a = "Selon l'article L. 1235-3 du Code du travail, l'indemnité est comprise entre 3 et 11 mois de salaire pour 4 ans d'ancienneté.";
    const out = guard(a);
    expect(out).toContain(CITATION_MASK);
    expect(out).not.toMatch(/11/);
  });

  it("A2c par le vrai circuit, ancienneté de la question", () => {
    const a = "Votre client a 4 ans d'ancienneté. L'article L. 1235-3 prévoit un maximum de 11 mois.";
    expect(guard(a, "Mon client a 4 ans d'ancienneté, que risque l'employeur ?")).not.toMatch(/11 mois/);
  });

  it("chiffre absent du barème : masqué", () => {
    const a = "Selon l'article L. 1235-3, l'indemnité est de 7 mois pour 4 ans d'ancienneté.";
    expect(guard(a)).not.toMatch(/7 mois/);
  });
});

/**
 * Barème linéarisé, forme réelle de L1235-3 (deux tableaux : cas général min/max, puis entreprises de moins
 * de onze salariés, minimum seul), passé par le vrai circuit lire_article. Cas mesurés à tort masqués :
 * l'ancienneté AVANT la fourchette (« Pour 4 ans d'ancienneté, … entre 3 et 5 mois »), et la ligne où la
 * même valeur sert d'ancienneté et de borne (« Pour 10 ans …, entre 3 et 10 mois »).
 * Valeurs fictives de même forme que le barème réel.
 */
import { describe, expect, it } from "vitest";
import { CITATION_MASK, maskCitations } from "../../../src/api/v1/praxia/agent/citation-guard";
import { createCitationSources, toolProof } from "../../../src/api/v1/praxia/agent/citation-sources";

const A = "Ancienneté du salarié dans l'entreprise (en années complètes)";
const MIN = "Indemnité minimale (en mois de salaire brut)";
const MAX = "Indemnité maximale (en mois de salaire brut)";
const general: Array<[string, string, string]> = [
  ["0", "Sans objet", "1"], ["1", "1", "2"], ["2", "3", "3,5"], ["3", "3", "4"], ["4", "3", "5"], ["5", "3", "6"],
  ["6", "3", "7"], ["7", "3", "8"], ["8", "3", "8"], ["9", "3", "9"], ["10", "3", "10"], ["11", "3", "10,5"],
  ["12", "3", "11"], ["13", "3", "11,5"], ["14", "3", "12"],
];
const small: Array<[string, string]> = [
  ["0", "Sans objet"], ["1", "0,5"], ["2", "0,5"], ["3", "1"], ["4", "1"], ["5", "1,5"], ["6", "1,5"],
  ["7", "2"], ["8", "2"], ["9", "2,5"], ["10", "2,5"],
];
const TEXT = [
  "Si le licenciement d'un salarié survient pour une cause qui n'est pas réelle et sérieuse, le juge peut proposer la réintégration du salarié dans l'entreprise, avec maintien de ses avantages acquis.",
  "Si l'une ou l'autre des parties refuse cette réintégration, le juge octroie au salarié une indemnité à la charge de l'employeur, dont le montant est compris entre les montants minimaux et maximaux fixés dans le tableau ci-dessous.",
  `${A} ; ${MIN} ; ${MAX}.`,
  ...general.map(([a, mi, ma]) => `${A} : ${a} ; ${MIN} : ${mi} ; ${MAX} : ${ma}.`),
  "En cas de licenciement opéré dans une entreprise employant habituellement moins de onze salariés, les montants minimaux fixés ci-dessous sont applicables, par dérogation à ceux fixés à l'alinéa précédent :",
  `${A} ; ${MIN}.`,
  ...small.map(([a, mi]) => `${A} : ${a} ; ${MIN} : ${mi}.`),
  "Pour déterminer le montant de l'indemnité, le juge peut tenir compte, le cas échéant, des indemnités de licenciement versées à l'occasion de la rupture.",
].join(" ");

const output = {
  id: "dila-legi-LEGIARTI000000000002",
  legifranceId: "LEGIARTI000000000002",
  citation: "Code du travail, art. L1235-3",
  title: "Article L1235-3",
  versionDate: "2017-09-24",
  text: TEXT,
  truncated: false,
};
const guard = (answer: string, question = "", text = TEXT) => {
  const src = createCitationSources(question);
  src.addProof(toolProof({ ...output, text }, { id: output.id }, "lire_article"));
  return maskCitations(answer, src.index()).text;
};

describe("barème L1235-3 : ancienneté avant la fourchette", () => {
  it("(a) « Pour 4 ans d'ancienneté, … entre 3 et 5 mois de salaire brut (article …) » : en clair", () => {
    const a =
      "Pour 4 ans d'ancienneté, l'indemnité est comprise entre 3 et 5 mois de salaire brut (article L. 1235-3 du Code du travail).";
    expect(guard(a)).toBe(a);
  });

  it("(b) « Pour 10 ans d'ancienneté, … entre 3 et 10 mois » : en clair (10 = ancienneté et borne)", () => {
    const a = "Pour 10 ans d'ancienneté, l'indemnité est comprise entre 3 et 10 mois (article L. 1235-3).";
    expect(guard(a)).toBe(a);
  });

  it("(a) sans virgule après « d'ancienneté » : le complément reste au chiffre qu'il suit", () => {
    const a =
      "Pour 4 ans d’ancienneté l’indemnité est comprise entre 3 et 5 mois de salaire brut (article L. 1235-3 du Code du travail).";
    expect(guard(a)).toBe(a);
  });

  it("(b) sans virgule : « Pour 10 ans d'ancienneté l'indemnité est comprise entre 3 et 10 mois »", () => {
    const a = "Pour 10 ans d’ancienneté l’indemnité est comprise entre 3 et 10 mois (article L. 1235-3).";
    expect(guard(a)).toBe(a);
  });

  it("tiret entre l'ancienneté et la fourchette : en clair", () => {
    const a = "Pour 4 ans d’ancienneté – entre 3 et 5 mois de salaire brut (article L. 1235-3).";
    expect(guard(a)).toBe(a);
  });

  it("sans virgule, la borne d'une autre ligne reste masquée (3 et 11 / 3 et 10 pour 4 ans)", () => {
    for (const bad of ["3 et 11 mois", "3 et 10 mois"]) {
      const a = `Pour 4 ans d’ancienneté l’indemnité est comprise entre ${bad} (article L. 1235-3).`;
      expect(guard(a)).not.toContain(bad);
    }
  });

  it("« 2 mois d'ancienneté » sans virgule reste masqué (colonne ancienneté)", () => {
    const a = "Pour 2 mois d’ancienneté l’indemnité va de 3 à 3,5 mois (article L. 1235-3).";
    expect(guard(a)).not.toMatch(/2 mois d’ancienneté/);
  });

  // Barème fictif où « 2 mois » existe en colonne minimum (ligne 2 : 2 à 3,5 mois), comme dans la relecture.
  const FICTIVE = [["2", "2", "3,5"], ["4", "3", "5"], ["9", "3", "11"]]
    .map(([a, mi, ma]) => `${A} : ${a} ; ${MIN} : ${mi} ; ${MAX} : ${ma}.`)
    .join(" ");

  // Ancienneté exprimée en mois : la colonne d'ancienneté est en années, le chiffre reste masqué.
  const seniorityInMonths: Array<[string, string]> = [
    ["R5f", "Selon l'article L. 1235-3, pour 2 mois – d'ancienneté – de 2 à 3,5 mois."],
    ["R5g", "Selon l'article L. 1235-3, ancienneté - 2 mois, indemnité de 2 à 3,5 mois."],
    ["U1", "Selon l'article L. 1235-3, pour une ancienneté totale de 2 mois, l'indemnité va de 2 à 3,5 mois."],
    ["U24", "Selon l'article L. 1235-3, pour une ancienneté d'environ 2 mois, l'indemnité va de 2 à 3,5 mois."],
    ["U11", "Selon l'article L. 1235-3, ancienneté - - 2 mois, indemnité de 2 à 3,5 mois."],
    ["T11d", "Selon l'article L. 1235-3, ancienneté -- 2 mois, indemnité de 2 à 3,5 mois."],
    ["U2", "Selon l'article L. 1235-3, ancienneté acquise : 2 mois, indemnité de 2 à 3,5 mois."],
    ["U5", "Selon l'article L. 1235-3, pour 2 mois révolus d'ancienneté, l'indemnité va de 2 à 3,5 mois."],
    ["U6", "Selon l'article L. 1235-3, pour 2 mois (ancienneté), l'indemnité va de 2 à 3,5 mois."],
    ["U12", "Selon l'article L. 1235-3, pour 2 mois - - d'ancienneté, l'indemnité va de 2 à 3,5 mois."],
    ["U13", "Selon l'article L. 1235-3, pour 2 mois, d'ancienneté, l'indemnité va de 2 à 3,5 mois."],
    ["U22", "Selon l'article L. 1235-3, pour 2 mois de salaire d'ancienneté, l'indemnité va de 2 à 3,5 mois."],
    ["U23", "Selon l'article L. 1235-3, concernant l'ancienneté, pour 2 mois l'indemnité va de 2 à 3,5 mois."],
    ["U3", "Selon l'article L. 1235-3, après 2 mois de présence dans l'entreprise, l'indemnité va de 2 à 3,5 mois."],
    ["U4", "Selon l'article L. 1235-3, après 2 mois de service, l'indemnité va de 2 à 3,5 mois."],
    ["A3c", "Selon l'article L. 1235-3, pour 2 mois d'ancienneté, l'indemnité va de 2 à 3,5 mois."],
    ["U7", "Selon l'article L. 1235-3, pour 2 mois d'anciennetés cumulées, l'indemnité va de 2 à 3,5 mois."],
    ["U8", "Selon l'article L. 1235-3, pour 2 mois d'anciennete, l'indemnité va de 2 à 3,5 mois."],
    ["U9", "Selon l'article L. 1235-3, pour 2 mois D'ANCIENNETÉ, l'indemnité va de 2 à 3,5 mois."],
    ["U10", "Selon l'article L. 1235-3, ancienneté — 2 mois, indemnité de 2 à 3,5 mois."],
  ];
  for (const [id, a] of seniorityInMonths) {
    it(`${id} : ancienneté en mois sur un barème en années, masquée`, () => {
      expect(guard(a)).not.toMatch(/2 mois/);
      expect(guard(a, "", FICTIVE)).not.toMatch(/2 mois/);
    });
  }

  // Test d'unité par proposition (segments bornés par . ; ? ! saut de ligne et virgule) : une proposition
  // d'ancienneté qui ne donne qu'une durée en mois ou en jours, sans ans, fait masquer la phrase.
  const monthOnlySeniority: Array<[string, string]> = [
    ["V3", "Selon l'article L. 1235-3, pour une ancienneté qui n'est en réalité que de 2 mois, l'indemnité va de 2 à 3,5 mois."],
    ["V3b", "Selon l'article L. 1235-3, pour une ancienneté totale effectivement acquise de 2 mois, de 2 à 3,5 mois."],
    ["V3e", "Selon l'article L. 1235-3, pour 2 ans, soit une ancienneté de 2 mois, de 2 à 3,5 mois."],
    ["V6e", "Selon l'article L. 1235-3, pour 2 ans de service, une ancienneté de 2 mois, de 2 à 3,5 mois."],
  ];
  for (const [id, a] of monthOnlySeniority) {
    it(`${id} : proposition d'ancienneté en mois sans ans, masquée`, () => {
      expect(guard(a, "", FICTIVE)).not.toMatch(/3,5/);
      expect(guard(a)).not.toMatch(/3,5/);
    });
  }

  it("V5 : ancienneté en mois dans la question, aucune ancre ; réponse sans ancienneté en ans masquée", () => {
    expect(guard("Selon l'article L. 1235-3, l'indemnité va de 2 à 3,5 mois.", "2 mois d'ancienneté", FICTIVE)).not.toMatch(/3,5/);
  });

  it("V5b : même question, borne seule citée dans une autre phrase : masquée", () => {
    const a = "Votre client vient d'arriver. Selon l'article L. 1235-3, l'indemnité maximale est de 3,5 mois.";
    expect(guard(a, "Mon client a 2 mois d'ancienneté, que risque l'employeur ?", FICTIVE)).not.toMatch(/3,5/);
  });

  it("V5 inverse : question en mois, réponse qui donne l'ancienneté en ans dans sa phrase : en clair", () => {
    const a = "Selon l'article L. 1235-3, pour 2 ans d'ancienneté, l'indemnité va de 2 à 3,5 mois.";
    expect(guard(a, "2 mois d'ancienneté", FICTIVE)).toBe(a);
  });

  const yearsClear: Array<[string, string]> = [
    ["V1", "Selon l'article L. 1235-3, l'indemnité est comprise entre 3 et 5 mois pour l'ancienneté de 4 ans."],
    ["V1b", "Selon l'article L. 1235-3, l'indemnité est comprise entre 3 et 5 mois pour une ancienneté de 4 ans."],
    ["V1e", "Selon l'article L. 1235-3, l'indemnité va de 3 à 5 mois, pour une ancienneté de 4 ans."],
    ["V2", "Selon l'ancienneté, l'article L. 1235-3 prévoit de 3 à 5 mois pour 4 ans."],
    ["V2b", "En fonction de l'ancienneté, l'article L. 1235-3 fixe de 3 à 5 mois pour 4 ans."],
    ["V6c", "En présence d'un licenciement abusif, l'article L. 1235-3 prévoit de 3 à 5 mois pour 4 ans d'ancienneté."],
    ["V6", "Selon l'article L. 1235-3, pour 4 ans d'ancienneté, de 3 à 5 mois, versés par le service de paie."],
  ];
  for (const [id, a] of yearsClear) {
    it(`${id} : ancienneté en ans, en clair`, () => {
      expect(guard(a)).toBe(a);
    });
  }

  // LIMITES ASSUMÉES du test par proposition.
  it("« 2 ans et 2 mois » d'ancienneté : masqué par prudence (règle miroir, limite)", () => {
    const a = "Selon l'article L. 1235-3, pour 2 ans et 2 mois d'ancienneté, l'indemnité va de 2 à 3,5 mois.";
    expect(guard(a, "", FICTIVE)).not.toMatch(/3,5/);
  });

  it("N6b : « 2 mois, compte tenu de l'ancienneté, et 3,5 mois au plus » est masqué (limite, à tort)", () => {
    const a = "Selon l'article L. 1235-3, il faut 2 mois, compte tenu de l'ancienneté, et 3,5 mois au plus.";
    expect(guard(a, "", FICTIVE)).not.toMatch(/3,5/);
  });

  // Règle lexicale : « ancienneté » (présence, service) + au plus 4 mots + « de », « d' » ou « : » introduisant un
  // chiffre en mois, semaines ou jours : phrase masquée, même avec un chiffre en ans ailleurs dans la phrase.
  const lexicalMonths: Array<[string, string, RegExp]> = [
    ["W2", "Selon l'article L. 1235-3, pour une ancienneté de 2 mois dans les 2 ans précédant le licenciement l'indemnité va de 2 à 3,5 mois.", /3,5/],
    ["W2b", "Selon l'article L. 1235-3, pour une ancienneté de 2 mois et non 2 ans l'indemnité va de 2 à 3,5 mois.", /3,5/],
    ["W2c", "Selon l'article L. 1235-3, pour une ancienneté de 2 mois et un plafond de 2 ans de salaire l'indemnité va de 2 à 3,5 mois.", /3,5/],
    ["W5", "Selon l'article L. 1235-3, pour une ancienneté de 1 mois (moins d'1 an) l'indemnité maximale est de 2 mois.", /2 mois/],
    ["V3f", "Selon l'article L. 1235-3, pour 2 ans et une ancienneté de 2 mois, l'indemnité va de 2 à 3,5 mois.", /3,5/],
  ];
  // Barème fictif complété : 1 an -> 1 à 2 mois.
  const FICTIVE_W = `${FICTIVE} ${A} : 1 ; ${MIN} : 1 ; ${MAX} : 2.`;
  for (const [id, a, shown] of lexicalMonths) {
    it(`${id} : « ancienneté de N mois » explicite, masquée`, () => {
      expect(guard(a, "", FICTIVE_W)).not.toMatch(shown);
      expect(guard(a)).not.toMatch(shown);
    });
  }

  // Règle miroir (« N mois d'ancienneté ») et exception R1b limitée à « N ans d'ancienneté de N à M ».
  const mirrorMonths: Array<[string, string]> = [
    ["X3", "Selon l'article L. 1235-3, pour 2 mois d'ancienneté dans les 2 ans l'indemnité va de 2 à 3,5 mois."],
    ["X4", "Selon l'article L. 1235-3, pour 2 mois d'ancienneté et 2 ans de salaire l'indemnité va de 2 à 3,5 mois."],
    ["X6", "Selon l'article L. 1235-3, pour 2 mois d'ancienneté (moins de 2 ans) l'indemnité va de 2 à 3,5 mois."],
    ["X5", "Selon l'article L. 1235-3, pour 2 ans d'ancienneté de 2 mois effectifs l'indemnité va de 2 à 3,5 mois."],
    ["X8", "Selon l'article L. 1235-3, pour une durée de 2 ans d'ancienneté de 2 mois seulement, de 2 à 3,5 mois."],
    ["X1", "Selon l'article L. 1235-3, pour 2 ans d'ancienneté de 2 mois, l'indemnité maximale est de 3,5 mois."],
  ];
  for (const [id, a] of mirrorMonths) {
    it(`${id} : ancienneté en mois autour de « d'ancienneté », masquée`, () => {
      expect(guard(a, "", FICTIVE_W)).not.toMatch(/3,5/);
      expect(guard(a)).not.toMatch(/3,5/);
    });
  }

  it("V6b : « le service RH » n'est pas une ancienneté : en clair", () => {
    const a = "Selon l'article L. 1235-3, pour 4 ans d'ancienneté, le service RH versera de 3 à 5 mois.";
    expect(guard(a)).toBe(a);
  });

  it("W7e : ancre en ans de la question, « compte tenu de l'ancienneté » sans chiffre : en clair", () => {
    const a = "Selon l'article L. 1235-3, compte tenu de l'ancienneté, l'indemnité va de 3 à 5 mois.";
    expect(guard(a, "mon client a 4 ans d'ancienneté")).toBe(a);
  });

  it("W7e sans ancre : même réponse sans ancienneté connue, masquée", () => {
    const a = "Selon l'article L. 1235-3, compte tenu de l'ancienneté, l'indemnité va de 3 à 5 mois.";
    expect(guard(a)).not.toMatch(/3 à 5 mois/);
  });

  it("W7 : proposition d'ancienneté sans chiffre étendue jusqu'à la fin de la phrase (« …, pour 4 ans ») : en clair", () => {
    const a = "En fonction de l'ancienneté, l'article L. 1235-3 fixe une indemnité de 3 à 5 mois, pour 4 ans.";
    expect(guard(a)).toBe(a);
  });

  it("U20 : ancienneté en jours, masquée", () => {
    const a = "Selon l'article L. 1235-3, pour 60 jours d'ancienneté, l'indemnité va de 2 à 3,5 mois.";
    expect(guard(a, "", FICTIVE)).not.toMatch(/60 jours/);
  });

  // Le mot d'ancienneté désigne UN seul chiffre : celui qui le précède ; la fourchette qui suit n'est pas une ancienneté.
  const seniorityClear: Array<[string, string, string]> = [
    ["R1b", "Selon l'article L. 1235-3, pour 2 ans d'ancienneté de 2 à 3,5 mois.", FICTIVE],
    ["R1b réel", "Selon l'article L. 1235-3, pour 4 ans d'ancienneté de 3 à 5 mois.", TEXT],
    ["U16", "Selon l'article L. 1235-3, pour 4 années d'ancienneté, l'indemnité va de 3 à 5 mois.", TEXT],
    ["U17", "Selon l'article L. 1235-3, pour un an d'ancienneté, l'indemnité va de 1 à 2 mois.", TEXT],
    ["U18", "Selon l'article L. 1235-3, pour quatre années d'ancienneté, l'indemnité va de trois à cinq mois.", TEXT],
    ["ancienneté après", "Selon l'article L. 1235-3, pour une ancienneté de 4 ans, l'indemnité va de 3 à 5 mois.", TEXT],
    ["ancienneté : N", "Selon l'article L. 1235-3, ancienneté : 4 ans, indemnité de 3 à 5 mois.", TEXT],
    ["4 ans de service", "Selon l'article L. 1235-3, après 4 ans de service, l'indemnité va de 3 à 5 mois.", TEXT],
  ];
  for (const [id, a, text] of seniorityClear) {
    it(`${id} : ancienneté désignée correctement, en clair`, () => {
      expect(guard(a, "", text)).toBe(a);
    });
  }

  // LIMITE ASSUMÉE (documentée dans citation-guard.ts) : la colonne minimum/maximum n'est pas vérifiée.
  // Une inversion DANS la bonne ligne passe en clair : les chiffres sont vrais et sur la ligne des 4 ans
  // (3 et 5 mois), c'est une erreur de raisonnement, pas une invention. Ces tests fixent ce comportement.
  const minMaxSwapped: Array<[string, string]> = [
    ["N4d", "Selon l'article L. 1235-3, pour 4 ans d'ancienneté, l'indemnité est de 3 mois maximum."],
    ["R2c", "Selon l'article L. 1235-3, pour 4 ans d'ancienneté maximum 3 mois."],
    ["R2d", "Selon l'article L. 1235-3, pour 4 ans d'ancienneté minimum 5 mois."],
    ["R5b", "Selon l'article L. 1235-3, pour 4 ans d'ancienneté, maximum - 3 mois."],
    ["T2", "Selon l'article L. 1235-3, pour 4 ans d'ancienneté : minimum 5 mois maximum 3 mois."],
    ["T8b", "Selon l'article L. 1235-3, pour 4 ans d'ancienneté, 5 mois d'indemnité minimale."],
    ["T11", "Selon l'article L. 1235-3, pour 4 ans d'ancienneté – minimum – 5 mois – maximum – 3 mois."],
  ];
  for (const [id, a] of minMaxSwapped) {
    it(`${id} : minimum/maximum inversés dans la bonne ligne, en clair (limite assumée)`, () => {
      expect(guard(a)).toBe(a);
    });
  }

  it("inversion avec une borne d'une autre ligne : masquée (« minimum 11 mois » pour 4 ans)", () => {
    const a = "Selon l'article L. 1235-3, pour 4 ans d'ancienneté : minimum 11 mois, maximum 3 mois.";
    expect(guard(a)).not.toMatch(/11/);
  });

  it("bornes de la bonne colonne nommées après l'unité : en clair", () => {
    const a = "Selon l'article L. 1235-3, pour 4 ans d'ancienneté, l'indemnité va de 3 mois minimum à 5 mois maximum.";
    expect(guard(a)).toBe(a);
  });

  it("« de 3 à 5 mois » après l'ancienneté : en clair", () => {
    const a = "Pour 4 ans d'ancienneté, l'indemnité va de 3 à 5 mois de salaire brut (article L. 1235-3).";
    expect(guard(a)).toBe(a);
  });

  it("ordre inverse, déjà correct : en clair", () => {
    const a = "Selon l'article L. 1235-3, l'indemnité est comprise entre 3 et 5 mois de salaire pour 4 ans d'ancienneté.";
    expect(guard(a)).toBe(a);
  });

  it("minimum et maximum nommés : en clair", () => {
    const a = "Pour 4 ans d'ancienneté, l'article L. 1235-3 fixe un minimum de 3 mois et un maximum de 5 mois.";
    expect(guard(a)).toBe(a);
  });

  it("« entre 3 et 11 mois » pour 4 ans : masqué", () => {
    const a = "Pour 4 ans d'ancienneté, l'indemnité est comprise entre 3 et 11 mois (article L. 1235-3).";
    const out = guard(a);
    expect(out).toContain(CITATION_MASK);
    expect(out).not.toMatch(/11/);
  });

  it("« entre 3 et 10 mois » pour 4 ans : masqué (10 est sur la ligne des 10 ans)", () => {
    const a = "Pour 4 ans d'ancienneté, l'indemnité est comprise entre 3 et 10 mois (article L. 1235-3).";
    const out = guard(a);
    expect(out).toContain(CITATION_MASK);
    expect(out).not.toMatch(/10 mois/);
  });

  it("10 ans : « 3 et 11 mois » masqué", () => {
    const a = "Pour 10 ans d'ancienneté, l'indemnité est comprise entre 3 et 11 mois (article L. 1235-3).";
    expect(guard(a)).not.toMatch(/11/);
  });

  it("petite entreprise : « 1 mois » pour 4 ans par le second tableau, en clair", () => {
    const a = "Dans une entreprise de moins de onze salariés, pour 4 ans d'ancienneté, le minimum est de 1 mois (article L. 1235-3).";
    expect(guard(a)).toBe(a);
  });
});

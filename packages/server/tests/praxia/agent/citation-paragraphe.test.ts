import { describe, it, expect } from "vitest";
import { buildSourceIndex, CITATION_MASK, maskCitations } from "../../../src/api/v1/praxia/agent/citation-guard";
import { bySize, byWord, joined, partChunks, runStream, type Kind } from "./citation-stream-helpers";

/**
 * Repros des écarts de l'ancienne libération (phrase, puis paragraphe) : `\n\n` ou `\n` au milieu
 * d'un élément, plafond. Avec la partie entière, la sortie doit être EXACTEMENT `maskCitations` du
 * texte entier.
 */
const idx = buildSourceIndex([]);
const expected = (t: string) => maskCitations(t, idx).text;

async function check(kind: Kind, text: string, splits: string[][]) {
  const want = expected(text);
  expect(want).toContain(CITATION_MASK);
  for (const pieces of splits) {
    const out = await runStream(partChunks(kind, pieces));
    expect(joined(out, kind), JSON.stringify(pieces.slice(0, 3))).toBe(want);
  }
}

// Écarts du prototype « par paragraphe » : un élément coupé par `\n\n`.
const ECARTS = [
  "Le préavis est de 3\n\nmois selon la convention.",
  "Un délai de 15\n\njours calendaires s'applique.",
  "Une indemnité de 3 864\n\n€ est due.",
  "Voir l'arrêt du\n\n12 mars 2020 sur ce point.",
];
// Relecture v4, B1 : un élément sur deux lignes (`\n` simple).
const B1 = [
  "Le préavis est de 3\nmois selon la convention.",
  "Voir l'article L.\n1234-9 du Code du travail.",
  "Voir l'arrêt du\n12 mars 2020 sur ce point.",
  "Voir l'arrêt\nDupont sur ce point.",
  "Selon Cass.\nsoc., 12 mars 2020, la règle.",
  "Une indemnité de 3 864\n€ est due.",
];
// Relecture v4, B2 : plus de 600 caractères sans fin de phrase, élément vers le plafond.
const B2 =
  "le salarié soutient que ".repeat(19) +
  "Cass. soc., 12 mars 2020 " +
  "le salarié soutient que ".repeat(3) +
  "et la phrase continue encore sans point final du tout ni rien";

describe("paragraphe : écarts du prototype (\\n\\n au milieu d'un élément)", () => {
  for (const text of ECARTS) {
    it(JSON.stringify(text), () => check("text", text, [[text], bySize(text, 1)]));
  }
});

describe("paragraphe : un \\n seul n'est jamais une frontière (B1)", () => {
  for (const text of B1) {
    it(JSON.stringify(text), () => check("text", text, [[text], bySize(text, 1)]));
  }
});

describe("paragraphe : le plafond retient sans couper (B2)", () => {
  it("repro exacte (bloc unique, caractère, mot)", () => check("text", B2, [[B2], bySize(B2, 1), byWord(B2)]));
  it("B2 précédé d'un paragraphe libre", () => {
    const text = `Introduction sans élément.\n\n${B2}`;
    return check("text", text, [[text], bySize(text, 1), byWord(text)]);
  });
});

describe("paragraphe : le raisonnement suit la même règle", () => {
  for (const text of [...ECARTS, B1[0]!, B2]) {
    it(JSON.stringify(text.slice(0, 40)), () => check("reasoning", text, [[text], bySize(text, 1)]));
  }
});

describe("paragraphe : fusion", () => {
  it("un paragraphe qui finit par un déclencheur ouvert est fusionné avec le suivant", async () => {
    const text = `Le délai applicable est de\n\n${"deux mois selon la convention, rien d'autre à signaler ici. ".repeat(4)}`;
    const want = expected(text);
    expect(want).toContain(CITATION_MASK);
    const out = await runStream(partChunks("text", bySize(text, 1)));
    expect(joined(out, "text")).toBe(want);
  });
});

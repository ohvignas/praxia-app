import { describe, it, expect } from "vitest";
import { buildSourceIndex, maskCitations } from "../../../src/api/v1/praxia/agent/citation-guard";
import { c, joined, partChunks, runStream, type Kind } from "./citation-stream-helpers";

/**
 * Fuzz du découpage (graine fixe). Corpus : toutes les repro des relectures v2 et v3
 * (scratchpad/relecture-350-v2.md, relecture-350-v3.md) et des formes courantes.
 * Propriétés, pour des centaines de découpages aléatoires (blocs de 1 à N caractères) :
 *  P1 la sortie du flux ne contient JAMAIS en clair un élément que `maskCitations` masque sur le texte entier ;
 *  P2 sans perte ni doublon : à la fin normale, sortie == maskCitations(texte entier) ;
 *  P3 coupure finale (abort / erreur) à une position aléatoire : toujours P1.
 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const filler = (n: number) => "m ".repeat(Math.floor(n / 2));

// [texte, valeurs brutes qui ne doivent jamais sortir]
const CORPUS: Array<[string, RegExp]> = [
  // v2
  ["Voir L.1234-9 pour ce point. Fin de la réponse.", /1234-9/],
  ["Voir L1235-3 pour ce point. Fin de la réponse.", /1235-3/],
  ["Voir Ass. plén., 22 avril 1980 sur ce point. Fin de la réponse.", /22 avril|1980/],
  ["Voir Ch. mixte, 12 mars 2020 sur ce point. Fin de la réponse.", /12 mars|2020/],
  ["La majoration est de vingt-cinq pour cent. Fin de la réponse.", /vingt|cinq pour/],
  ["Le délai est de quarante-huit heures. Fin de la réponse.", /quarante|huit heures/],
  ["Le plafond est de dix-huit mois de salaire. Fin de la réponse.", /dix-huit/],
  ["Il perçoit un tiers du salaire. Fin de la réponse.", /tiers/],
  ["Voir l'arrêt Constant 1980 sur ce point. Fin de la réponse.", /Constant|1980/],
  ["L'indemnité est de 3 864 €. Fin de la réponse.", /864/],
  ["Le délai est de 48 h. Fin de la réponse.", /48 h/],
  ["Soit 10 jours, voire 20 selon le cas. Fin.", /10 jours|voire 20/],
  ["Article 700 du CPC : 1 000 € pour les frais. Fin.", /700|1 000/],
  ["Elle touche la moitié du salaire. Fin.", /moitié/],
  ["Je pense à l'article L. 9999-1 et à 37 %. Puis je réponds.", /9999|37 ?%/],
  ["La majoration est de 10 % puis 20 %. Fin.", /10 %|20 %/],
  ["Voir Cass. soc., 12 mars 2020, n° 18-12.345. Fin.", /18-12|12 mars/],
  ["Selon l'article 1240 du Code civil, c'est ainsi. Fin.", /1240|Code civil/],
  ["Plafond de 1 500 euros et 3 mois de préavis. Fin.", /1 500|3 mois/],
  // v3
  ["Voir Cass. soc., 12 juill. 2010, sur ce point. Fin.", /2010|juill/],
  ["Voir Cass. soc., 1er juill. 2010, sur ce point. Fin.", /2010|juill/],
  ["Voir Cass. soc., 12 Juill. 2010, sur ce point. Fin.", /2010/],
  ["Voir Cass. soc., 3 fév. 2010, sur ce point. Fin.", /2010/],
  ["Voir Cass. soc., 3 fev. 2010, sur ce point. Fin.", /2010/],
  ["Ligne un.\nVoir Cass. soc., 22 avril 1980 pour ce point.\nFin.", /1980|22 avril/],
  [`${"mot ".repeat(146)}vingt-cinq pour cent suite sans point ${"x ".repeat(400)}. Fin.`, /vingt|cinq pour/],
  [`${filler(590)}art. L. 9999-1 suite sans point ${"x ".repeat(300)}. Fin.`, /9999/],
  [`${filler(596)}3 864 € suite sans point ${"x ".repeat(300)}. Fin.`, /864/],
  [`${filler(588)}Cass. soc., 12 mars 2020 suite sans point ${"x ".repeat(300)}. Fin.`, /12 mars|2020/],
  [`${filler(560)}vingt-cinq pour cent, ${filler(40)}puis L. 8888-2 et 45 %. Fin.`, /vingt|8888|45 ?%/],
  // texte ordinaire (aucun masque attendu) : sans perte ni doublon
  ["Bonjour. Voici une réponse sans citation, avec des phrases. Et la suite ! Enfin ?\nLigne suivante.", /(?!)/],
];

const SEED = 20261115;
const kinds: Kind[] = ["text", "reasoning"];
const idx = buildSourceIndex([]);

function randomSplit(text: string, rand: () => number): string[] {
  const max = [2, 5, 12, 40][Math.floor(rand() * 4)]!;
  const out: string[] = [];
  for (let i = 0; i < text.length; ) {
    const n = 1 + Math.floor(rand() * max);
    out.push(text.slice(i, i + n));
    i += n;
  }
  return out;
}

describe("fuzz du découpage (graine fixe)", () => {
  for (const kind of kinds) {
    CORPUS.forEach(([text, raw], ti) => {
      it(`${kind} #${ti} : P1+P2 sur 120 découpages aléatoires, P3 sur 40 coupures`, async () => {
        const rand = rng(SEED + ti * 101 + (kind === "text" ? 0 : 7));
        const expected = maskCitations(text, idx).text;
        expect(expected).not.toMatch(raw);
        for (let i = 0; i < 120; i++) {
          const out = await runStream(partChunks(kind, randomSplit(text, rand)));
          expect(JSON.stringify(out)).not.toMatch(raw); // P1
          expect(joined(out, kind)).toBe(expected); // P2
        }
        for (let i = 0; i < 40; i++) {
          const pieces = randomSplit(text, rand);
          const keep = 1 + Math.floor(rand() * pieces.length);
          const end = rand() < 0.5 ? c({ type: "abort" }) : c({ type: "error", errorText: "boom" });
          const out = await runStream([c({ type: `${kind}-start`, id: "p" }), ...pieces.slice(0, keep).map((delta) => c({ type: `${kind}-delta`, id: "p", delta })), end]);
          expect(JSON.stringify(out)).not.toMatch(raw); // P3
        }
      });
    });
  }
});

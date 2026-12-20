import { describe, it, expect } from "vitest";
import type { UIMessageChunk } from "ai";
import { buildSourceIndex, maskCitations } from "../../../src/api/v1/praxia/agent/citation-guard";
import { createCitationMaskTransform } from "../../../src/api/v1/praxia/agent/citation-mask-stream";

/**
 * Propriété : quel que soit le découpage du flux (blocs de 1 à 8 caractères, mot par mot, un seul
 * bloc), la sortie est EXACTEMENT `maskCitations` du texte entier, et aucune valeur brute n'apparaît
 * dans ce qui part vers le client (texte comme raisonnement).
 */
const FORMS: Array<[string, RegExp]> = [
  ["Voir L.1234-9 pour ce point. Fin de la réponse.", /1234/],
  ["Voir L1235-3 pour ce point. Fin de la réponse.", /1235/],
  ["Voir Ass. plén., 22 avril 1980 sur ce point. Fin de la réponse.", /22 avril|1980/],
  ["Voir Ch. mixte, 12 mars 2020 sur ce point. Fin de la réponse.", /12 mars|2020/],
  ["La majoration est de vingt-cinq pour cent. Fin de la réponse.", /vingt|cinq pour/],
  ["Le délai est de quarante-huit heures. Fin de la réponse.", /quarante|huit/],
  ["Le plafond est de dix-huit mois de salaire. Fin de la réponse.", /dix-huit|18/],
  ["Il perçoit un tiers du salaire. Fin de la réponse.", /tiers/],
  ["Voir l'arrêt Constant 1980 sur ce point. Fin de la réponse.", /Constant|1980/],
  ["L'indemnité est de 3 864 €. Fin de la réponse.", /3 864|864/],
  ["Le délai est de 48 h. Fin de la réponse.", /48/],
  ["La majoration est de 10 % puis 20 %. Fin de la réponse.", /10 %|20 %/],
  ["Voir Cass. soc., 12 mars 2020, n° 18-12.345. Fin de la réponse.", /18-12|12 mars/],
  ["Selon l'article 1240 du Code civil, c'est ainsi. Fin de la réponse.", /1240|civil/],
];

type Kind = "text" | "reasoning";
function chunksFor(kind: Kind, _text: string, pieces: string[]): UIMessageChunk[] {
  return [
    { type: `${kind}-start`, id: "p" },
    ...pieces.map((delta) => ({ type: `${kind}-delta`, id: "p", delta })),
    { type: `${kind}-end`, id: "p" },
    { type: "finish" },
  ] as unknown as UIMessageChunk[];
}
// eslint-disable-next-line security/detect-non-literal-regexp
const bySize = (text: string, n: number) => text.match(new RegExp(`[\\s\\S]{1,${n}}`, "g")) ?? [];
const byWord = (text: string) => text.match(/\S+\s*/g) ?? [];

async function run(chunks: UIMessageChunk[]): Promise<UIMessageChunk[]> {
  const input = new ReadableStream<UIMessageChunk>({
    start(c) {
      for (const ch of chunks) c.enqueue(ch);
      c.close();
    },
  });
  const out: UIMessageChunk[] = [];
  const reader = input.pipeThrough(createCitationMaskTransform({ question: "" })).getReader();
  for (;;) {
    const r = await reader.read();
    if (r.done) return out;
    out.push(r.value);
  }
}
const joined = (out: UIMessageChunk[], kind: Kind) =>
  out.map((c) => (c.type === `${kind}-delta` ? (c as { delta: string }).delta : "")).join("");

const idx = buildSourceIndex([]);

describe("propriété : sortie du flux == maskCitations(texte entier), pour tout découpage", () => {
  for (const kind of ["text", "reasoning"] as const) {
    for (const [text, raw] of FORMS) {
      it(`${kind} : ${text.slice(0, 40)}`, async () => {
        const expected = maskCitations(text, idx).text;
        expect(expected).not.toMatch(raw);
        const splits: string[][] = [[text], byWord(text)];
        for (let n = 1; n <= 8; n++) splits.push(bySize(text, n));
        for (const pieces of splits) {
          const out = await run(chunksFor(kind, text, pieces));
          const got = joined(out, kind);
          expect(got).toBe(expected);
          expect(JSON.stringify(out)).not.toMatch(raw);
        }
      });
    }
  }

  it("une valeur vérifiée est libérée à l'identique, quel que soit le découpage", async () => {
    const text = "Majoration de vingt-cinq pour cent selon L.1234-9. Fin.";
    const idx2 = buildSourceIndex(["Majoration de 25 %. art. L1234-9"]);
    expect(maskCitations(text, idx2).text).toBe(text);
    for (const n of [1, 3, 8]) {
      const input = new ReadableStream<UIMessageChunk>({
        start(c) {
          for (const ch of chunksFor("text", text, bySize(text, n))) c.enqueue(ch);
          c.close();
        },
      });
      const out: UIMessageChunk[] = [];
      const reader = input.pipeThrough(createCitationMaskTransform({ question: "Majoration de 25 % ? L1234-9 ?" })).getReader();
      for (;;) {
        const r = await reader.read();
        if (r.done) break;
        out.push(r.value);
      }
      expect(joined(out, "text")).toBe(text);
    }
  });
});

describe("retenue par partie entière", () => {
  it("partie entière : le texte sans élément ne sort qu'à text-end, d'un seul bloc", async () => {
    const text = `Bonjour à tous.\n\n${"suite sans élément ".repeat(20)}`;
    const out = await run(chunksFor("text", text, bySize(text, 5)));
    const deltas = out.filter((c) => c.type === "text-delta");
    expect(deltas).toHaveLength(1);
    expect(out.indexOf(deltas[0]!)).toBe(out.findIndex((c) => c.type === "text-end") - 1);
    expect(joined(out, "text")).toBe(text);
  });

  it("sans plafond : un texte long sans frontière est retenu jusqu'à la fin, puis masqué d'un bloc, sans perte", async () => {
    const long = `${"mot ".repeat(200)}vingt-cinq pour cent ${"mot ".repeat(50)}${"u".repeat(900)} fin`;
    const out = await run(chunksFor("text", long, bySize(long, 7)));
    expect(joined(out, "text")).toBe(maskCitations(long, idx).text);
    expect(joined(out, "text")).not.toMatch(/vingt|cinq/);
    expect(out.filter((c) => c.type === "text-delta").length).toBe(1);
  });

  it("coût linéaire : 40 000 caractères en blocs de 3, sans explosion", async () => {
    const long = "Phrase ordinaire sans citation du tout. ".repeat(1000);
    const t0 = Date.now();
    const out = await run(chunksFor("text", long, bySize(long, 3)));
    expect(joined(out, "text")).toBe(long);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});

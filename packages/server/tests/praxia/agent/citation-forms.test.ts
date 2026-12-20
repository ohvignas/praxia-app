import { describe, it, expect } from "vitest";
import type { UIMessageChunk } from "ai";
import { buildSourceIndex, maskCitations, CITATION_MASK } from "../../../src/api/v1/praxia/agent/citation-guard";
import { createCitationMaskTransform } from "../../../src/api/v1/praxia/agent/citation-mask-stream";

const idx = (...texts: string[]) => buildSourceIndex(texts);
const mask = (text: string, ...sources: string[]) => maskCitations(text, idx(...sources)).text;

describe("formes de jurisprudence masquées (aucune valeur ne survit)", () => {
  const cases: Array<[string, RegExp]> = [
    ["Voir Soc., 12 mars 2020, n° 18-12.345.", /12 mars|18-12/],
    ["Voir Civ. 1re, 3 juin 2019.", /3 juin|2019/],
    ["Voir Crim. 4 mai 2021.", /4 mai|2021/],
    ["Voir Com. 5 juil. 2018.", /juil|2018/],
    ["Voir Cass. Soc. 22 avr. 1980.", /1980/],
    ["Selon un arrêt du 12 mars 2020, le juge décide.", /12 mars|2020/],
    ["Selon l'arret du 12/03/2020, le juge décide.", /12\/03|2020/],
    ["Selon le pourvoi n° 18-12.345, le juge décide.", /18-12/],
    ["Selon l'arrêt X, le juge décide.", /arrêt X/],
    ["Selon l'arret Constant, le juge décide.", /Constant/],
    ["Voir CE, 12 mars 2020, n° 400000.", /12 mars/],
  ];
  for (const [text, raw] of cases) {
    it(text, () => {
      const out = mask(text, "Code du travail art. L1232-1 licenciement");
      expect(out).toContain(CITATION_MASK);
      expect(out).not.toMatch(raw);
    });
  }

  it("date ISO d'une source distante : arrêt vérifié, pas masqué", () => {
    const out = mask("Voir Soc., 12 mars 2020.", JSON.stringify({ decision_date: "2020-03-12", juridiction: "Cass. soc." }));
    expect(out).toBe("Voir Soc., 12 mars 2020.");
  });

  it("nom d'arrêt : mot entier (« constante » ne valide pas « Constant »)", () => {
    expect(mask("Voir l'arrêt Constant.", "la valeur constante")).toContain(CITATION_MASK);
    expect(mask("Voir l'arrêt Constant.", "arrêt Constant rendu")).toBe("Voir l'arrêt Constant.");
  });

  it("année seule : exige la juridiction à proximité dans la source", () => {
    expect(mask("Voir Cass. soc. 2008.", "Une pièce de 2008 sans rapport")).toContain(CITATION_MASK);
    expect(mask("Voir Cass. soc. 2008.", "Cass. soc. 2008, arrêt fictif")).toBe("Voir Cass. soc. 2008.");
  });
});

describe("formes chiffrées masquées", () => {
  const cases: Array<[string, RegExp]> = [
    ["Majoration de vingt-cinq pour cent.", /vingt|cinq|25/],
    ["Préavis de quatorze jours.", /quatorze/],
    ["Indemnité de 1/4 de mois par année.", /1\/4/],
    ["Indemnité de un tiers de mois.", /tiers/],
    ["Contrepartie de 1/10e du salaire.", /1\/10/],
    ["Délai de 48 heures.", /48/],
    ["Délai de quatre-vingt-dix jours.", /quatre|90/],
    ["Délai de vingt et un jours.", /vingt/],
    ["Plafond de dix-sept mois.", /dix-sept|17/],
  ];
  for (const [text, raw] of cases) {
    it(text, () => {
      const out = mask(text, "sans aucun chiffre pertinent");
      expect(out).toContain(CITATION_MASK);
      expect(out).not.toMatch(raw);
    });
  }

  it("nombre composé présent dans la source : non masqué (« vingt-cinq » = 25)", () => {
    expect(mask("Majoration de vingt-cinq pour cent.", "majoration de 25 %")).toBe("Majoration de vingt-cinq pour cent.");
    expect(mask("Majoration de 25 %.", "majoration de vingt-cinq pour cent")).toBe("Majoration de 25 %.");
  });

  it("« vingt-cinq » n'est pas lu comme la fourchette 20 à 5", () => {
    expect(mask("Majoration de vingt-cinq pour cent.", "20 % et 5 %")).toContain(CITATION_MASK);
  });

  it("heure du jour et date ordinaire : jamais masquées", () => {
    expect(mask("Audience à 14 heures le 12/03/2020.", "")).toBe("Audience à 14 heures le 12/03/2020.");
  });
});

describe("sources : parcours récursif, début de ligne, doubles échappements", () => {
  async function run(output: unknown, answer: string) {
    const chunks: UIMessageChunk[] = [
      { type: "tool-input-available", toolCallId: "c", toolName: "chercher_bibliotheque_juridique", input: {} },
      { type: "tool-output-available", toolCallId: "c", output },
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: answer },
      { type: "text-end", id: "t" },
      { type: "finish" },
    ];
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
      if (r.done) break;
      out.push(r.value);
    }
    return out.map((c) => (c.type === "text-delta" ? c.delta : "")).join("");
  }

  it("snippet multi-lignes : un chiffre ou un article en début de ligne est reconnu", async () => {
    const out = await run(
      { results: [{ citation: "art. L1235-3", snippet: "Barème :\nTrois mois de salaire.\n25 % en cas de faute.\nL. 1235-4 aussi." }] },
      "Indemnité de trois mois, majoration de 25 % (L. 1235-3 et L. 1235-4).",
    );
    expect(out).toBe("Indemnité de trois mois, majoration de 25 % (L. 1235-3 et L. 1235-4).");
  });

  it("sortie MCP doublement échappée : reconnue", async () => {
    const out = await run({ content: [{ type: "text", text: '{"snippet":"Barème\\n25 % de majoration"}' }] }, "Majoration de 25 %.");
    expect(out).toBe("Majoration de 25 %.");
  });

  it("tour sans outil de recherche : masqué aussi (règle « jamais sortir »)", async () => {
    const out = await run({ ok: true }, "Le délai est de 12 mois (L. 1471-1).");
    expect(out).toBe(`Le délai est de ${CITATION_MASK} (${CITATION_MASK}).`);
    expect(out).not.toMatch(/12 mois|1471/);
  });
});

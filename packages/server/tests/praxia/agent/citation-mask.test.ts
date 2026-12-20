import { describe, it, expect } from "vitest";
import type { UIMessageChunk } from "ai";
import { buildSourceIndex, maskCitations, CITATION_MASK } from "../../../src/api/v1/praxia/agent/citation-guard";
import { createCitationMaskTransform } from "../../../src/api/v1/praxia/agent/citation-mask-stream";

const LEGAL = "chercher_bibliotheque_juridique";
const lib = (snippet: string) => ({
  count: 1,
  results: [{ citation: "Code du travail, art. L3121-36", title: "Heures supplémentaires", snippet }],
});

async function run(chunks: UIMessageChunk[], question = "Quelle majoration ?") {
  const input = new ReadableStream<UIMessageChunk>({
    start(c) {
      for (const ch of chunks) c.enqueue(ch);
      c.close();
    },
  });
  const out: UIMessageChunk[] = [];
  const reader = input.pipeThrough(createCitationMaskTransform({ question })).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out.push(value);
  }
  return out;
}
const text = (out: UIMessageChunk[]) => out.map((c) => (c.type === "text-delta" ? c.delta : "")).join("");
const everything = (out: UIMessageChunk[]) => JSON.stringify(out);

const turn = (deltas: string[], output: unknown = lib("Majoration de salaire."), tool = LEGAL): UIMessageChunk[] => [
  { type: "tool-input-available", toolCallId: "c1", toolName: tool, input: {} },
  { type: "tool-output-available", toolCallId: "c1", output },
  { type: "text-start", id: "t" },
  ...deltas.map((delta): UIMessageChunk => ({ type: "text-delta", id: "t", delta })),
  { type: "text-end", id: "t" },
  { type: "finish" },
];

describe("maskCitations (pur)", () => {
  it("masque taux, article et arrêt non retrouvés, garde le vérifié", () => {
    const idx = buildSourceIndex([JSON.stringify(lib("Majoration de 25 %."))]);
    const r = maskCitations("25 % ; 10 % ; L. 3121-36 ; L. 9999-1 ; arrêt Constant, Cass. soc. 22 avr. 1980.", idx);
    expect(r.text).toBe(`25 % ; ${CITATION_MASK} ; L. 3121-36 ; ${CITATION_MASK} ; ${CITATION_MASK}.`);
    expect(r.masked).toEqual({ article: 1, chiffre: 1, jurisprudence: 1 });
  });
});

describe("createCitationMaskTransform", () => {
  it("Q4 : « 10 % puis 20 % » absents des extraits -> masqués, valeur absente de tout le flux", async () => {
    const out = await run(turn(["La majoration est de 10 % puis 20 % selon l'horaire."]));
    expect(text(out)).toBe(`La majoration est de ${CITATION_MASK} puis ${CITATION_MASK} selon l'horaire.`);
    expect(everything(out)).not.toMatch(/10 %|20 %/);
  });

  it("arrêt Constant 1980 sans hit -> bloqué partout", async () => {
    const out = await run(turn(["Voir l'arrêt Constant, Cass. soc. 22 avr. 1980 sur ce point."]));
    expect(text(out)).toBe(`Voir l'${CITATION_MASK} sur ce point.`);
    expect(everything(out)).not.toMatch(/Constant|1980/);
  });

  it("un taux présent dans un extrait s'affiche normalement", async () => {
    const out = await run(turn(["La majoration est de 25 % (L. 3121-36)."], lib("Majoration de 25 % pour les 8 premières heures.")));
    expect(text(out)).toBe("La majoration est de 25 % (L. 3121-36).");
    expect(out.some((c) => c.type === "message-metadata")).toBe(false);
  });

  it("fragment coupé entre deux chunks : jamais de valeur brute émise", async () => {
    const out = await run(turn(["La majoration est de 1", "0 ", "% puis", " 2", "0 %. Voir L", ". 1331", "-2 et l'arr", "êt Constant, Cass. soc. 22 av", "r. 1980."]));
    expect(text(out)).toBe(
      `La majoration est de ${CITATION_MASK} puis ${CITATION_MASK}. Voir ${CITATION_MASK} et l'${CITATION_MASK}.`,
    );
    expect(everything(out)).not.toMatch(/10 ?%|20 ?%|1331|Constant|1980/);
  });

  it("nombre en lettres coupé et durée vérifiée : libéré à l'identique", async () => {
    const out = await run(turn(["Le délai est de ci", "nq jours ouvr", "ables."], lib("cinq jours ouvrables")));
    expect(text(out)).toBe("Le délai est de cinq jours ouvrables.");
  });

  it("partie entière : rien n'est affiché avant text-end, puis tout d'un bloc", async () => {
    const out = await run(turn(["Bonjour, voici une réponse.\n\nPuis la suite ", "sans fin et la suite."]));
    const deltas = out.filter((c) => c.type === "text-delta");
    expect(deltas).toHaveLength(1);
    expect(text(out)).toBe("Bonjour, voici une réponse.\n\nPuis la suite sans fin et la suite.");
  });

  it("chiffres tirés de la question ou du dossier -> non masqués", async () => {
    const dossier = { passages: [{ piece: "contrat.txt", texte: "Préavis de 2 mois. Clause pénale de 15 %." }] };
    const out = await run(
      turn(["Avec 5 ans d'ancienneté, le préavis de 2 mois et la clause de 15 % s'appliquent."], dossier, "chercher_dans_ce_dossier"),
      "Mon client a 5 ans d'ancienneté",
    );
    expect(text(out)).toBe("Avec 5 ans d'ancienneté, le préavis de 2 mois et la clause de 15 % s'appliquent.");
  });

  it("metadata : comptes seulement, aucune valeur masquée", async () => {
    const out = await run(turn(["Majoration de 10 % ; arrêt Constant, Cass. soc. 22 avr. 1980."]));
    const meta = out.find((c) => c.type === "message-metadata") as unknown as {
      messageMetadata: { custom: { citationCheck: { masked: Record<string, number> } } };
    };
    expect(meta.messageMetadata.custom.citationCheck.masked).toEqual({ article: 0, chiffre: 1, jurisprudence: 1 });
    expect(out.at(-1)?.type).toBe("finish");
    expect(everything(out)).not.toMatch(/10 %|Constant|1980/);
  });

  // Essai p1 du 06/12/2026 : bandeau « 4 articles, 1 arrêt » sous une réponse où rien n'était masqué.
  const reasoning = (delta: string, ended = true): UIMessageChunk[] => [
    { type: "reasoning-start", id: "r" },
    { type: "reasoning-delta", id: "r", delta },
    ...(ended ? [{ type: "reasoning-end", id: "r" } as const] : []),
  ];
  const counts = (out: UIMessageChunk[]) =>
    (out.find((c) => c.type === "message-metadata") as { messageMetadata: { custom: { citationCheck: { masked: unknown } } } } | undefined)
      ?.messageMetadata.custom.citationCheck.masked;

  it.each([true, false])("réflexion masquée (terminée : %s), réponse intacte : aucun compte sous la réponse", async (ended) => {
    const out = await run([...reasoning("Je crois que c'est L. 9999-1, arrêt Constant, Cass. soc. 22 avr. 1980.", ended), ...turn(["Voir L. 3121-36."])]);
    expect(text(out)).toBe("Voir L. 3121-36.");
    expect(everything(out)).toContain(CITATION_MASK);
    expect(everything(out)).not.toMatch(/9999|Constant|1980/);
    expect(counts(out)).toBeUndefined();
  });

  it("réflexion et réponse masquées : seuls les éléments de la réponse sont comptés", async () => {
    const out = await run([...reasoning("Peut-être L. 9999-1 ou L. 9999-2."), ...turn(["La majoration est de 10 %."])]);
    expect(everything(out)).not.toMatch(/9999|10 %/);
    expect(counts(out)).toEqual({ article: 0, chiffre: 1, jurisprudence: 0 });
  });

  it("réponse interrompue sur un élément incomplet : il est masqué et compté", async () => {
    const out = await run(turn(["La majoration est de 1"]).filter((c) => c.type !== "text-end"));
    expect(text(out)).toBe(`La majoration est de ${CITATION_MASK}`);
    expect(counts(out)).toEqual({ article: 0, chiffre: 1, jurisprudence: 0 });
  });
});

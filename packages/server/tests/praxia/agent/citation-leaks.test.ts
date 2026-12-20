import { describe, it, expect } from "vitest";
import type { UIMessageChunk } from "ai";
import { createCitationMaskTransform } from "../../../src/api/v1/praxia/agent/citation-mask-stream";

/**
 * Les 4 fuites relevées à la relecture de #350, prouvées au niveau du FLUX (ce qui part vers le
 * client, donc ce que le renderer affiche, enregistre, copie et exporte) :
 *  B1 préfixe libéré seul ; B2 nombre en lettres par petits blocs ; B3 raisonnement ;
 *  B4 arguments et aperçus des outils d'écriture. Puis coupure en plein milieu d'un fragment.
 */
type Kind = "text" | "reasoning";
const c = (x: object) => x as unknown as UIMessageChunk;
const bySize = (s: string, n: number) => s.match(new RegExp(`[\\s\\S]{1,${n}}`, "g")) ?? []; // eslint-disable-line security/detect-non-literal-regexp

async function drain(
  chunks: UIMessageChunk[],
  end: "close" | "error" = "close",
  opts: Partial<Parameters<typeof createCitationMaskTransform>[0]> = {},
): Promise<UIMessageChunk[]> {
  const input = new ReadableStream<UIMessageChunk>({
    start(ctrl) {
      for (const ch of chunks) ctrl.enqueue(ch);
      if (end === "close") ctrl.close();
      else ctrl.error(new Error("flux amont coupé"));
    },
  });
  const out: UIMessageChunk[] = [];
  const reader = input.pipeThrough(createCitationMaskTransform({ question: "", ...opts })).getReader();
  try {
    for (;;) {
      const r = await reader.read();
      if (r.done) return out;
      out.push(r.value);
    }
  } catch {
    return out;
  }
}
const deltas = (kind: Kind, pieces: string[]): UIMessageChunk[] => [
  c({ type: `${kind}-start`, id: "p" }),
  ...pieces.map((delta) => c({ type: `${kind}-delta`, id: "p", delta })),
  c({ type: `${kind}-end`, id: "p" }),
  c({ type: "finish" }),
];

describe("B1 : un préfixe n'est jamais libéré seul dans une phrase qui contient un élément", () => {
  const cases: Array<[string, RegExp]> = [
    ["Voir L.1234-9 pour ce point.", /1234/],
    ["Voir L1235-3 pour ce point.", /1235/],
    ["Voir Ass. plén., 22 avril 1980 sur ce point.", /22 avril|1980/],
    ["Voir Ch. mixte, 12 mars 2020 sur ce point.", /12 mars|2020/],
    ["Le plafond est de vingt-neuf mois.", /vingt-|neuf/],
  ];
  for (const [text, raw] of cases) {
    it(`B1 ${text}`, async () => {
      for (const pieces of [[text], bySize(text, 3), bySize(text, 1)]) {
        const out = await drain(deltas("text", pieces));
        expect(JSON.stringify(out)).not.toMatch(raw);
      }
    });
  }
});

describe("B2 : nombre en lettres arrivant par petits blocs", () => {
  const cases: Array<[string, number, RegExp]> = [
    ["La majoration est de vingt-cinq pour cent.", 1, /vingt|cinq pour/],
    ["La majoration est de vingt-cinq pour cent.", 3, /vingt|cinq pour/],
    ["Le délai est de quarante-huit heures.", 1, /quarante|huit/],
    ["Le plafond est de dix-huit mois.", 3, /dix-huit/],
    ["Il perçoit un tiers du salaire.", 1, /tiers/],
    ["Voir l'arrêt Constant 1980 sur ce point.", 3, /Constant|1980/],
  ];
  for (const [text, n, raw] of cases) {
    it(`B2 blocs de ${n} : ${text}`, async () => {
      const out = await drain(deltas("text", bySize(text, n)));
      expect(JSON.stringify(out)).not.toMatch(raw);
    });
  }
});

describe("B3 : le raisonnement est masqué comme le texte", () => {
  it("B3 reasoning-delta : « article L. 9999-1 et 37 % » ne sort pas", async () => {
    const out = await drain(deltas("reasoning", ["Je pense à l'article L. 9999-1 et à 37 %. Puis je réponds."]));
    expect(JSON.stringify(out)).not.toMatch(/9999|37 ?%/);
  });
  it("B3 reasoning-delta par blocs de 2", async () => {
    const out = await drain(deltas("reasoning", bySize("Je pense à l'article L. 9999-1 et à 37 %. Fin.", 2)));
    expect(JSON.stringify(out)).not.toMatch(/9999|37 ?%/);
  });
});

describe("B4 : outils d'écriture (creer_document, envoyer_email)", () => {
  const RAW = /9999|37 ?%/;
  it("B4 les arguments en cours de frappe ne sont jamais relayés bruts", async () => {
    const out = await drain([
      c({ type: "tool-input-start", toolCallId: "k", toolName: "creer_document" }),
      c({ type: "tool-input-delta", toolCallId: "k", inputTextDelta: '{"body":"L. 9999-1 prévoit 37 %"}' }),
      c({ type: "finish" }),
    ]);
    expect(JSON.stringify(out)).not.toMatch(RAW);
  });
  it("B4 les arguments complets (carte de validation) sont masqués", async () => {
    const out = await drain([
      c({ type: "tool-input-available", toolCallId: "k", toolName: "envoyer_email", input: { to: ["a@b.fr"], subject: "37 %", text: "L. 9999-1 prévoit 37 %." } }),
      c({ type: "finish" }),
    ]);
    expect(JSON.stringify(out)).not.toMatch(RAW);
  });
  it("B4 l'aperçu d'un outil d'écriture n'est pas une source et n'atteint pas le client", async () => {
    const out = await drain([
      c({ type: "tool-input-start", toolCallId: "k", toolName: "creer_document" }),
      c({ type: "tool-output-available", toolCallId: "k", output: { preview: "L'article L. 9999-1 prévoit 37 %" } }),
      c({ type: "text-start", id: "t" }),
      c({ type: "text-delta", id: "t", delta: "L'article L. 9999-1 prévoit 37 %. Fin." }),
      c({ type: "text-end", id: "t" }),
      c({ type: "finish" }),
    ]);
    expect(JSON.stringify(out)).not.toMatch(RAW);
  });
});

describe("coupure en plein milieu d'un fragment : rien de non vérifié n'atteint le client", () => {
  const RAW = /vingt|cinq|1235|L\. ?12/;
  const fragments = ["La majoration est de vingt-", "La majoration est de vingt-cinq pou", "Voir L. 12", "Voir L. 1235-"];
  for (const kind of ["text", "reasoning"] as const) {
    for (const frag of fragments) {
      for (const how of ["abort", "error", "close", "upstream-error"] as const) {
        it(`${kind} / « ${frag} » / ${how}`, async () => {
          const head = [c({ type: `${kind}-start`, id: "p" }), c({ type: `${kind}-delta`, id: "p", delta: frag })];
          const tail =
            how === "abort" ? [c({ type: "abort" })] : how === "error" ? [c({ type: "error", errorText: "boom" })] : [];
          const out = await drain([...head, ...tail], how === "upstream-error" ? "error" : "close");
          // « message enregistré » = ce que le client a reçu : aucun fragment non vérifié, ni brut ni partiel.
          const persisted = out
            .map((x) => (x.type === `${kind}-delta` ? (x as unknown as { delta: string }).delta : ""))
            .join("");
          expect(persisted).not.toMatch(RAW);
          expect(JSON.stringify(out)).not.toMatch(RAW);
        });
      }
    }
  }
});

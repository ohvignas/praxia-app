import { describe, it, expect } from "vitest";
import type { UIMessageChunk } from "ai";
import { buildSourceIndex, CITATION_MASK, maskCitations } from "../../../src/api/v1/praxia/agent/citation-guard";
import { createCitationMaskTransform } from "../../../src/api/v1/praxia/agent/citation-mask-stream";
import { createCitationSources } from "../../../src/api/v1/praxia/agent/citation-sources";
import { bySize, c, joined, partChunks, runStream, splits } from "./citation-stream-helpers";

/**
 * Masquage par partie entière : chaque partie `text-*` / `reasoning-*` est retenue jusqu'à sa fin,
 * puis masquée d'un bloc avec l'index de ce moment. La sortie ne dépend jamais du découpage.
 */
describe("A2 : élément fusionné plus long que l'ancienne fenêtre de lecture", () => {
  const seed = [`Voir l'arrêt Dupont, plus loin.${" x".repeat(60)} Cass. soc. 2020.`];
  const text = `Voir l'arrêt Dupont\n\nCass.${" soc.".repeat(40)} 2020, la règle.`;
  it("bloc unique, caractère, 5 caractères : sortie == maskCitations(texte entier)", async () => {
    const want = maskCitations(text, buildSourceIndex([...seed, ""])).text;
    expect(want).toContain(CITATION_MASK);
    for (const pieces of [[text], bySize(text, 1), bySize(text, 5)]) {
      expect(joined(await runStream(partChunks("text", pieces), { seedSources: seed }), "text")).toBe(want);
    }
  });
});

describe("A3 : une source qui arrive pendant une partie ouverte", () => {
  const pad = " Le salarié soutient que la procédure est irrégulière.".repeat(4);
  const text = `Le préavis est de 3 mois.${pad}\n\nRappel : le préavis est de 3 mois.${pad}`;
  const tool = [
    c({ type: "tool-input-start", toolCallId: "c1", toolName: "chercher_bibliotheque_juridique" }),
    c({ type: "tool-input-available", toolCallId: "c1", toolName: "chercher_bibliotheque_juridique", input: { query: "préavis licenciement" } }),
    c({ type: "tool-output-available", toolCallId: "c1", output: { results: [{ snippet: "Le préavis est de 3 mois." }] } }),
  ];
  const want = maskCitations(text, buildSourceIndex(["Le préavis est de 3 mois.", ""])).text;

  it("quelle que soit la position de la source entre deux chunks : maskCitations(texte, index de fin)", async () => {
    expect(want).toBe(text);
    for (const at of [0, 1, 30, 100, 250, text.length - 1, text.length]) {
      const out = await runStream([
        c({ type: "text-start", id: "t" }),
        ...(at > 0 ? [c({ type: "text-delta", id: "t", delta: text.slice(0, at) })] : []),
        ...tool,
        ...(at < text.length ? [c({ type: "text-delta", id: "t", delta: text.slice(at) })] : []),
        c({ type: "text-end", id: "t" }),
        c({ type: "finish" }),
      ]);
      expect(joined(out, "text"), `source à ${at}`).toBe(want);
    }
  });

  it("source ajoutée côté producteur (guardTools) avant text-end : même résultat", async () => {
    const src = createCitationSources("");
    const ts = new TransformStream<UIMessageChunk, UIMessageChunk>();
    const w = ts.writable.getWriter();
    const out: UIMessageChunk[] = [];
    const reader = ts.readable.pipeThrough(createCitationMaskTransform({ question: "", sources: src })).getReader();
    const pump = (async () => {
      for (;;) {
        const r = await reader.read();
        if (r.done) break;
        out.push(r.value);
      }
    })();
    await w.write(c({ type: "text-start", id: "t" }));
    await w.write(c({ type: "text-delta", id: "t", delta: text.slice(0, 120) }));
    src.add({ snippet: "Le préavis est de 3 mois." });
    await w.write(c({ type: "text-delta", id: "t", delta: text.slice(120) }));
    await w.write(c({ type: "text-end", id: "t" }));
    await w.write(c({ type: "finish" }));
    await w.close();
    await pump;
    expect(joined(out, "text")).toBe(want);
  });
});

describe("partie entière : rien n'est affiché avant la fin de la partie", () => {
  it("aucun delta avant text-end, même avec des paragraphes", async () => {
    const ts = new TransformStream<UIMessageChunk, UIMessageChunk>();
    const w = ts.writable.getWriter();
    const got: UIMessageChunk[] = [];
    const reader = ts.readable.pipeThrough(createCitationMaskTransform({ question: "" })).getReader();
    const pump = (async () => {
      for (;;) {
        const r = await reader.read();
        if (r.done) break;
        got.push(r.value);
      }
    })();
    await w.write(c({ type: "text-start", id: "t" }));
    await w.write(c({ type: "text-delta", id: "t", delta: `Bonjour.\n\n${"Suite sans élément. ".repeat(40)}\n\nFin.` }));
    await new Promise((r) => setTimeout(r, 10));
    expect(got.some((x) => x.type === "text-delta")).toBe(false);
    await w.write(c({ type: "text-end", id: "t" }));
    await w.close();
    await pump;
    expect(got.filter((x) => x.type === "text-delta")).toHaveLength(1);
  });

  it("toutes les formes de découpage donnent maskCitations du texte entier (texte et raisonnement)", async () => {
    const text = "Le préavis est de 3\n\nmois.\n\nVoir l'arrêt du\n12 mars 2020 et Cass. soc., 12 mars 2020.";
    const want = maskCitations(text, buildSourceIndex([""])).text;
    for (const kind of ["text", "reasoning"] as const) {
      for (const pieces of splits(text)) expect(joined(await runStream(partChunks(kind, pieces)), kind)).toBe(want);
    }
  });
});

describe("C3 / C4 : régressions du flux", () => {
  it("C3 : text-start répété sur le même id ne perd pas le texte retenu", async () => {
    const out = await runStream([
      c({ type: "text-start", id: "t" }),
      c({ type: "text-delta", id: "t", delta: "Texte retenu sans fin. Voir le contrat" }),
      c({ type: "text-start", id: "t" }),
      c({ type: "text-delta", id: "t", delta: " suite." }),
      c({ type: "text-end", id: "t" }),
      c({ type: "finish" }),
    ]);
    expect(joined(out, "text")).toBe("Texte retenu sans fin. Voir le contrat suite.");
  });

  it("C4 : providerMetadata des deltas (signature de raisonnement) conservée", async () => {
    const out = await runStream([
      c({ type: "reasoning-start", id: "r" }),
      c({ type: "reasoning-delta", id: "r", delta: "Je réfléchis." }),
      c({ type: "reasoning-delta", id: "r", delta: "", providerMetadata: { anthropic: { signature: "SIG" } } }),
      c({ type: "reasoning-end", id: "r" }),
      c({ type: "finish" }),
    ]);
    const deltas = out.filter((x) => x.type === "reasoning-delta") as unknown as Array<{ delta: string; providerMetadata?: unknown }>;
    expect(deltas.map((d) => d.delta).join("")).toBe("Je réfléchis.");
    expect(deltas.at(-1)?.providerMetadata).toEqual({ anthropic: { signature: "SIG" } });
  });
});

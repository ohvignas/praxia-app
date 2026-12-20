import { describe, it, expect, vi } from "vitest";
import { tool, type ToolSet, type UIMessageChunk } from "ai";
import { z } from "zod";
import { buildSourceIndex, CITATION_MASK } from "../../../src/api/v1/praxia/agent/citation-guard";
import {
  createCitationSources,
  guardTools,
  historySources,
  maskTextArgs,
  writeToolNames,
} from "../../../src/api/v1/praxia/agent/citation-sources";
import { createCitationMaskTransform } from "../../../src/api/v1/praxia/agent/citation-mask-stream";

const RAW = /L\. ?9999-1|37 ?%/;

describe("maskTextArgs", () => {
  it("masque body/text/subject, pas les identifiants ni le titre", () => {
    const out = maskTextArgs(
      { dossierId: "d-1", title: "Note", body: "L'article L. 9999-1 prévoit 37 %.", to: ["a@b.fr"], subject: "37 % de plus" },
      buildSourceIndex([]),
    ) as Record<string, unknown>;
    expect(out.dossierId).toBe("d-1");
    expect(out.title).toBe("Note");
    expect(out.to).toEqual(["a@b.fr"]);
    expect(JSON.stringify(out)).not.toMatch(RAW);
    expect(String(out.body)).toContain(CITATION_MASK);
  });
});

describe("guardTools", () => {
  const writeSpy = vi.fn((_: { body: string }) => ({ ok: true, preview: "L. 9999-1 prévoit 37 %" }));
  const readSpy = vi.fn(() => ({ results: [{ snippet: "Majoration de 25 % (L. 1234-9)" }] }));
  const tools = {
    creer_document: tool({
      description: "w",
      inputSchema: z.object({ body: z.string() }),
      needsApproval: true,
      execute: (a) => writeSpy(a),
    }),
    chercher_bibliotheque_juridique: tool({ description: "r", inputSchema: z.object({}), execute: () => readSpy() }),
    autre_ecriture: tool({
      description: "w2",
      inputSchema: z.object({ text: z.string() }),
      needsApproval: true,
      execute: ({ text }) => ({ text }),
    }),
  } satisfies ToolSet;

  it("écriture : arguments masqués avant exécution, sortie hors sources ; lecture : sortie ajoutée", async () => {
    const sources = createCitationSources("");
    const guarded = guardTools(tools, sources) as Record<string, { execute: (i: unknown, o: unknown) => Promise<unknown> }>;
    await guarded.creer_document!.execute({ body: "Voir L. 9999-1 : 37 %." }, {});
    expect(JSON.stringify(writeSpy.mock.calls[0])).not.toMatch(RAW);
    expect(sources.index().articles.has("L9999-1")).toBe(false);
    await guarded.chercher_bibliotheque_juridique!.execute({}, {});
    expect(sources.index().articles.has("L1234-9")).toBe(true);
    expect(sources.index().figures.has("25|%")).toBe(true);
  });

  it("tout outil soumis à approbation est un outil d'écriture", () => {
    expect([...writeToolNames(tools)].sort()).toEqual(["autre_ecriture", "creer_document"]);
  });
});

describe("flux : arguments d'outil et sources", () => {
  async function run(chunks: UIMessageChunk[], opts: Parameters<typeof createCitationMaskTransform>[0]) {
    const input = new ReadableStream<UIMessageChunk>({
      start(c) {
        for (const ch of chunks) c.enqueue(ch);
        c.close();
      },
    });
    const out: UIMessageChunk[] = [];
    const reader = input.pipeThrough(createCitationMaskTransform(opts)).getReader();
    for (;;) {
      const r = await reader.read();
      if (r.done) return out;
      out.push(r.value);
    }
  }
  const text = (out: UIMessageChunk[]) => out.map((c) => (c.type === "text-delta" ? c.delta : "")).join("");

  it("tool-input-delta jamais relayé ; tool-input-available masqué", async () => {
    const out = await run(
      [
        { type: "tool-input-start", toolCallId: "c", toolName: "creer_document" },
        { type: "tool-input-delta", toolCallId: "c", inputTextDelta: '{"body":"L. 9999-1 prévoit 37 %"}' },
        { type: "tool-input-available", toolCallId: "c", toolName: "creer_document", input: { title: "N", body: "L. 9999-1 prévoit 37 %." } },
        { type: "finish" },
      ] as UIMessageChunk[],
      { question: "" },
    );
    expect(out.some((c) => c.type === "tool-input-delta")).toBe(false);
    expect(JSON.stringify(out)).not.toMatch(RAW);
  });

  it("l'aperçu d'un outil d'écriture n'est pas une source : la réponse qui le reprend est masquée", async () => {
    const out = await run(
      [
        { type: "tool-input-start", toolCallId: "c", toolName: "creer_document" },
        { type: "tool-output-available", toolCallId: "c", output: { preview: "L'article L. 9999-1 prévoit 37 %" } },
        { type: "text-start", id: "t" },
        { type: "text-delta", id: "t", delta: "L'article L. 9999-1 prévoit 37 %. Fin." },
        { type: "text-end", id: "t" },
        { type: "finish" },
      ] as UIMessageChunk[],
      { question: "" },
    );
    expect(JSON.stringify(out)).not.toMatch(RAW);
    expect(text(out)).toContain(CITATION_MASK);
  });

  it("historique du fil : message de l'avocat et sortie d'outil d'un tour précédent comptent comme sources", async () => {
    const seed = historySources([
      { role: "user", parts: [{ type: "text", text: "Le contrat prévoit un préavis de 3 mois." }] },
      {
        role: "assistant",
        parts: [
          { type: "tool-chercher_bibliotheque_juridique", output: { results: [{ citation: "art. L1234-1", snippet: "25 %" }] } },
          { type: "tool-creer_document", output: { preview: "L. 9999-1 prévoit 37 %" } },
          { type: "text", text: "Réponse précédente du modèle : 99 %" },
        ],
      },
    ]);
    const out = await run(
      [
        { type: "text-start", id: "t" },
        { type: "text-delta", id: "t", delta: "Préavis de 3 mois, majoration de 25 % (L. 1234-1) ; pas 99 % ni 37 %. Fin." },
        { type: "text-end", id: "t" },
        { type: "finish" },
      ] as UIMessageChunk[],
      { question: "Et pour la suite ?", seedSources: seed },
    );
    expect(text(out)).toContain("Préavis de 3 mois, majoration de 25 % (L. 1234-1)");
    expect(text(out)).not.toMatch(/99 ?%|37 ?%/);
  });
});

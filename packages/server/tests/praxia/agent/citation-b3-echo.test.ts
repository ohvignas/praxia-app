import { describe, it, expect } from "vitest";
import { tool, type ToolSet, type UIMessageChunk } from "ai";
import { z } from "zod";
import { CITATION_MASK } from "../../../src/api/v1/praxia/agent/citation-guard";
import { createCitationSources, guardTools, historySources } from "../../../src/api/v1/praxia/agent/citation-sources";
import { c, joined, runStream } from "./citation-stream-helpers";

/**
 * B3 : une sortie d'outil qui recopie l'entrée écrite par le modèle n'est jamais une source.
 */
const ARG = "Code du travail article L. 1234-9 préavis de 2 mois";
const ANSWER = "L'article L. 1234-9 du Code du travail fixe un préavis de 2 mois.";
const RAW = /1234-9|2 mois/;

const answerChunks = (pre: UIMessageChunk[] = []): UIMessageChunk[] => [
  ...pre,
  c({ type: "text-start", id: "t" }),
  c({ type: "text-delta", id: "t", delta: ANSWER }),
  c({ type: "text-end", id: "t" }),
  c({ type: "finish" }),
];

type Exec = Record<string, { execute: (i: unknown, o: unknown) => Promise<unknown> }>;

describe("B3 : la recopie de l'entrée n'est pas une source", () => {
  it("guardTools : lire_piece({piece}) qui recopie l'argument, puis réponse qui le cite → masquée", async () => {
    const tools = {
      lire_piece: tool({
        description: "r",
        inputSchema: z.object({ piece: z.string() }),
        execute: ({ piece }) => ({ found: false, message: `Aucune pièce ne correspond à « ${piece} ».`, available: ["contrat.pdf"] }),
      }),
    } satisfies ToolSet;
    const sources = createCitationSources("");
    await (guardTools(tools, sources) as Exec).lire_piece!.execute({ piece: ARG }, {});
    const out = await runStream(answerChunks(), { sources });
    expect(joined(out, "text")).toContain(CITATION_MASK);
    expect(JSON.stringify(out)).not.toMatch(RAW);
  });

  it("flux : tool-output-available de lire_piece qui recopie l'entrée → pas une source", async () => {
    const out = await runStream(
      answerChunks([
        c({ type: "tool-input-start", toolCallId: "x", toolName: "lire_piece" }),
        c({ type: "tool-input-available", toolCallId: "x", toolName: "lire_piece", input: { piece: ARG } }),
        c({ type: "tool-output-available", toolCallId: "x", output: { found: false, message: `Aucune pièce ne correspond à « ${ARG} ».` } }),
      ]),
    );
    expect(joined(out, "text")).toContain(CITATION_MASK);
    expect(joined(out, "text")).not.toMatch(RAW);
  });

  it("historique : sortie de lire_piece qui recopie l'entrée → pas une source", async () => {
    const seed = historySources([
      {
        role: "assistant",
        parts: [{ type: "tool-lire_piece", toolCallId: "x", input: { piece: ARG }, output: { message: `Aucune pièce ne correspond à « ${ARG} ».` } }],
      },
    ]);
    const out = await runStream(answerChunks(), { seedSources: seed });
    expect(joined(out, "text")).not.toMatch(RAW);
  });

  it("historique : outils frontend (ouvrir_dossier) hors sources", async () => {
    const seed = historySources([
      {
        role: "assistant",
        parts: [{ type: "tool-ouvrir_dossier", toolCallId: "y", input: { caseId: "zz" }, output: { error: `Dossier introuvable: ${ARG}` } }],
      },
    ]);
    const out = await runStream(answerChunks(), { seedSources: seed });
    expect(joined(out, "text")).not.toMatch(RAW);
  });

  it("guardTools : outil MCP / inconnu → sortie hors sources", async () => {
    const tools = {
      mcp_outil_tiers: tool({ description: "r", inputSchema: z.object({}), execute: () => ({ echo: ANSWER }) }),
    } satisfies ToolSet;
    const sources = createCitationSources("");
    await (guardTools(tools, sources) as Exec).mcp_outil_tiers!.execute({}, {});
    const out = await runStream(answerChunks(), { sources });
    expect(joined(out, "text")).not.toMatch(RAW);
  });

  it("une vraie source de lecture reste une source (pas de recopie)", async () => {
    const tools = {
      chercher_bibliotheque_juridique: tool({
        description: "r",
        inputSchema: z.object({ query: z.string() }),
        execute: () => ({ results: [{ snippet: "Article L. 1234-9 du Code du travail : préavis de 2 mois." }] }),
      }),
    } satisfies ToolSet;
    const sources = createCitationSources("");
    await (guardTools(tools, sources) as Exec).chercher_bibliotheque_juridique!.execute({ query: "préavis" }, {});
    const out = await runStream(answerChunks(), { sources });
    expect(joined(out, "text")).toBe(ANSWER);
  });
});

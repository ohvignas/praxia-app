/**
 * Serveur juridique injoignable : l'assistant ne doit pas répondre « de mémoire » avec des articles ou des chiffres
 * présentés comme vérifiés. Deux garde-fous, testés ici sur le vrai code :
 *  - la garde des citations masque dans le flux tout article, délai ou montant qui ne vient d'aucune source ;
 *  - la consigne donnée au modèle lui dit de répondre sans source vérifiée et de le signaler.
 * Ce test ne prouve pas ce que dira un vrai modèle : il prouve que ce qu'il écrirait de mémoire est masqué.
 */
import { describe, expect, it } from "vitest";
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { CITATION_MASK } from "../../../src/api/v1/praxia/agent/citation-guard";
import { createCitationSources, guardTools } from "../../../src/api/v1/praxia/agent/citation-sources";
import { remoteLegalErrorMessage } from "../../../src/legal-remote/client";
import { c, joined, partChunks, runStream, splits } from "./citation-stream-helpers";

type Exec = { execute: (i: unknown, o: unknown) => Promise<unknown> };
const QUERY = "durée du préavis de démission";
const UNREACHABLE = remoteLegalErrorMessage("unreachable");

// L'outil tel que l'assistant le voit quand le serveur est injoignable : il rend le message d'erreur, aucun extrait.
const tools: ToolSet = {
  chercher_bibliotheque_juridique: tool({
    description: "recherche juridique",
    inputSchema: z.object({ query: z.string() }),
    execute: () => Promise.resolve({ error: UNREACHABLE }),
  }),
};

describe("serveur juridique injoignable : rien de mémoire ne sort comme vérifié", () => {
  it("the unreachable message tells the model to answer without a verified source and to say so", () => {
    expect(UNREACHABLE).toContain("injoignable pour le moment");
    expect(UNREACHABLE).toContain("sans source vérifiée");
    expect(UNREACHABLE).toContain("signale-le à l'avocat");
  });

  it("a failed search feeds no source, so articles and figures written from memory are masked", async () => {
    const sources = createCitationSources("");
    const guarded = guardTools(tools, sources) as Record<string, Exec>;
    const output = await guarded.chercher_bibliotheque_juridique!.execute({ query: QUERY }, { toolCallId: "s1", messages: [] });
    expect(sources.index().articles.size).toBe(0);

    const fromMemory =
      "La bibliothèque juridique est injoignable, je réponds sans source vérifiée.\\n\\n" +
      "Selon l'article L. 1237-1 du Code du travail, le préavis de démission est de deux mois.";
    for (const pieces of splits(fromMemory)) {
      const out = await runStream(
        [
          c({ type: "tool-input-start", toolCallId: "s1", toolName: "chercher_bibliotheque_juridique" }),
          c({ type: "tool-input-available", toolCallId: "s1", toolName: "chercher_bibliotheque_juridique", input: { query: QUERY } }),
          c({ type: "tool-output-available", toolCallId: "s1", output }),
          ...partChunks("text", pieces),
        ],
        { question: "Quel préavis pour une démission ?", sources },
      );
      const text = joined(out, "text");
      expect(text).toContain("injoignable");
      expect(text).not.toMatch(/L\\. ?1237-1/);
      expect(text).toContain(CITATION_MASK);
    }
  });
});

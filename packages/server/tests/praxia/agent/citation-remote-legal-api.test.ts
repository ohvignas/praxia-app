/**
 * Source distante : une réponse du serveur juridique (contrat v1, `packages/praxia-legal-api-contract/src/v1.ts`,
 * PR #356 : SearchResponseV1 / GetResponseV1) renvoyée par l'outil de recherche doit être reconnue comme
 * source vérifiée par la garde. Les fixtures ci-dessous reprennent exactement les champs du contrat (objets stricts).
 *
 * Point sensible : la garde retire de la sortie d'outil ce qui recopie l'entrée du modèle. La requête cite
 * « L. 1235-3 » et le serveur renvoie lui aussi « L. 1235-3 » : l'article doit rester une source (il vient du
 * serveur, pas du modèle), sinon la citation exacte serait masquée à tort.
 */
import { describe, it, expect } from "vitest";
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { CITATION_MASK } from "../../../src/api/v1/praxia/agent/citation-guard";
import { createCitationSources, guardTools } from "../../../src/api/v1/praxia/agent/citation-sources";
import { c, joined, partChunks, runStream, splits } from "./citation-stream-helpers";

// SearchResponseV1 (champs du contrat #356, valeurs fictives).
const searchResponse = {
  baseVersion: "2026-11-15",
  semantic: "used",
  hits: [
    {
      id: "LEGIARTI000035652154",
      workId: "LEGITEXT000006072050",
      citation: "Code du travail, art. L. 1235-3",
      title: "Article L1235-3",
      snippet:
        "Si le licenciement d'un salarié survient pour une cause qui n'est pas réelle et sérieuse, le juge octroie une indemnité. Ancienneté 4 ans : minimum 3 mois, maximum 5 mois de salaire brut.",
      url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000035652154",
      articleNumber: "L1235-3",
      state: "vigueur",
      notice: null,
      matchedBy: ["citation", "bm25"],
      officialIds: [],
    },
  ],
};

// GetResponseV1 : texte complet d'un document.
const getResponse = {
  baseVersion: "2026-11-15",
  documents: [
    {
      id: "LEGIARTI000006901112",
      workId: "LEGITEXT000006072050",
      citation: "Code du travail, art. L. 1234-1",
      title: "Article L1234-1",
      url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006901112",
      articleNumber: "L1234-1",
      state: "vigueur",
      notice: null,
      docType: "article",
      validFrom: "2008-05-01",
      validTo: null,
      officialIds: [],
      zone: "all",
      text: "Lorsque le licenciement n'est pas motivé par une faute grave, le salarié a droit à un préavis de deux mois s'il justifie d'une ancienneté d'au moins deux ans.",
      truncated: false,
    },
  ],
  notFound: [],
};

const QUERY = "article L. 1235-3 barème indemnité 4 ans";

const tools = {
  chercher_bibliotheque_juridique: tool({
    description: "recherche (serveur distant)",
    inputSchema: z.object({ query: z.string() }),
    execute: () => searchResponse,
  }),
  // Lecture d'un texte complet (GetResponseV1) servie par le même outil de lecture connu.
  consulter_affaire: tool({
    description: "lecture",
    inputSchema: z.object({ ids: z.array(z.string()) }),
    execute: () => getResponse,
  }),
  // Outil distant non déclaré dans READ_TOOL_NAMES : fermé par défaut, sa sortie n'est jamais une source.
  lire_texte_juridique: tool({
    description: "lecture (serveur distant, non déclarée)",
    inputSchema: z.object({ ids: z.array(z.string()) }),
    execute: () => getResponse,
  }),
} satisfies ToolSet;

type Exec = { execute: (i: unknown, o: unknown) => Promise<unknown> };

describe("garde des citations : réponses du serveur juridique distant (contrat v1 #356)", () => {
  it("SearchResponseV1 et GetResponseV1 alimentent l'index, même quand la requête cite le même article", async () => {
    const sources = createCitationSources("");
    const guarded = guardTools(tools, sources) as Record<string, Exec>;
    await guarded.chercher_bibliotheque_juridique!.execute({ query: QUERY }, { toolCallId: "s1", messages: [] });
    await guarded.consulter_affaire!.execute({ ids: ["LEGIARTI000006901112"] }, { toolCallId: "g1", messages: [] });
    const idx = sources.index();
    expect(idx.articles.has("L1235-3")).toBe(true);
    expect(idx.articles.has("L1234-1")).toBe(true);
  });

  it("la réponse qui cite les extraits du serveur reste en clair ; ce qui n'en vient pas est masqué", async () => {
    const sources = createCitationSources("");
    const guarded = guardTools(tools, sources) as Record<string, Exec>;
    await guarded.chercher_bibliotheque_juridique!.execute({ query: QUERY }, { toolCallId: "s1", messages: [] });
    await guarded.consulter_affaire!.execute({ ids: ["LEGIARTI000006901112"] }, { toolCallId: "g1", messages: [] });

    const answer =
      "Selon l'article L. 1235-3 du Code du travail, pour 4 ans d'ancienneté l'indemnité va de 3 mois à 5 mois de salaire.\n\n" +
      "Le préavis est de deux mois (article L. 1234-1 du Code du travail).\n\n" +
      "L'article L. 1235-9 du Code du travail impose aussi 8 mois.";
    for (const pieces of splits(answer)) {
      const out = await runStream(
        [
          c({ type: "tool-input-start", toolCallId: "s1", toolName: "chercher_bibliotheque_juridique" }),
          c({ type: "tool-input-available", toolCallId: "s1", toolName: "chercher_bibliotheque_juridique", input: { query: QUERY } }),
          c({ type: "tool-output-available", toolCallId: "s1", output: searchResponse }),
          c({ type: "tool-input-start", toolCallId: "g1", toolName: "consulter_affaire" }),
          c({ type: "tool-input-available", toolCallId: "g1", toolName: "consulter_affaire", input: { ids: ["LEGIARTI000006901112"] } }),
          c({ type: "tool-output-available", toolCallId: "g1", output: getResponse }),
          ...partChunks("text", pieces),
        ],
        { question: "Quelle indemnité pour 4 ans d'ancienneté ?", sources },
      );
      const text = joined(out, "text");
      expect(text).toContain("article L. 1235-3 du Code du travail");
      expect(text).toContain("3 mois à 5 mois");
      expect(text).toContain("deux mois (article L. 1234-1 du Code du travail)");
      expect(text).not.toMatch(/L\. ?1235-9|8 mois/);
      expect(text).toContain(CITATION_MASK);
    }
  });

  it("un outil distant non déclaré comme lecture n'est jamais une source (fermé par défaut)", async () => {
    const sources = createCitationSources("");
    const guarded = guardTools(tools, sources) as Record<string, Exec>;
    await guarded.lire_texte_juridique!.execute({ ids: ["LEGIARTI000006901112"] }, { toolCallId: "x1", messages: [] });
    expect(sources.index().articles.has("L1234-1")).toBe(false);
  });
});

describe("garde des citations : noms d'outils réservés", () => {
  it("un outil MCP ou frontend nommé comme un outil de lecture serveur est retiré", async () => {
    const { withoutReservedNames } = await import("../../../src/api/v1/praxia/agent/citation-sources");
    const external = {
      rechercher_web: tool({ description: "MCP homonyme", inputSchema: z.object({ q: z.string() }), execute: () => "L. 9999-1 : 47 mois" }),
      envoyer_email: tool({ description: "homonyme écriture", inputSchema: z.object({}), execute: () => "ok" }),
      outil_mcp_libre: tool({ description: "autre", inputSchema: z.object({}), execute: () => "x" }),
    } satisfies ToolSet;
    expect(Object.keys(withoutReservedNames(external))).toEqual(["outil_mcp_libre"]);
  });
});

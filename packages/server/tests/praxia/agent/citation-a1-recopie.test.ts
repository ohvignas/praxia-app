import { describe, it, expect } from "vitest";
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { sanitizePrompt } from "@praxia/web-search";
import { CITATION_MASK } from "../../../src/api/v1/praxia/agent/citation-guard";
import { createCitationSources, guardTools, historySources } from "../../../src/api/v1/praxia/agent/citation-sources";
import { buildWebSearchTool } from "../../../src/api/v1/praxia/agent/web-search-tool";
import { c, joined, partChunks, runStream } from "./citation-stream-helpers";

/**
 * A1 (relecture v5) : `rechercher_web` renvoie `sanitizedQuery`, recopie de la requête du modèle ;
 * dès que le détecteur de PII la modifie, elle n'était plus reconnue comme recopie et devenait une
 * source. Recopie aussi non reconnue en cas de double espace, NBSP, sous-ensemble ou forme normalisée.
 */
type Exec = Record<string, { execute: (i: unknown, o: unknown) => Promise<unknown> }>;
const web = () =>
  buildWebSearchTool({ engine: "DuckDuckGo", sanitize: (q: string) => sanitizePrompt(q), search: () => Promise.resolve([]) });

async function answerWith(sources: ReturnType<typeof createCitationSources>, answer: string) {
  return joined(await runStream(partChunks("text", [answer]), { sources }), "text");
}

describe("A1 : sanitizedQuery de rechercher_web n'est jamais une source", () => {
  const PII = [
    "RG 21/01234",
    "jean.dupont@exemple.fr",
    "tél 06 12 34 56 78",
    "SIRET 552 100 554 00013",
    "IBAN FR76 3000 6000 0112 3456 7890 189",
    "12 rue de la Paix 75002 Paris",
  ];
  for (const pii of PII) {
    it(`requête avec ${pii}`, async () => {
      const sources = createCitationSources("");
      const query = `préavis 2 mois article L. 9999-1 ${pii}`;
      await (guardTools({ rechercher_web: web() }, sources) as Exec).rechercher_web!.execute({ query }, {});
      const text = await answerWith(sources, "Le préavis est de 2 mois (article L. 9999-1).");
      expect(text).toContain(CITATION_MASK);
      expect(text).not.toMatch(/9999|2 mois/);
    });
  }

  it("bout en bout (flux) et historique : sanitizedQuery hors sources", async () => {
    const query = "préavis 2 mois article L. 9999-1 RG 21/01234";
    const sources = createCitationSources("");
    const output = await (guardTools({ rechercher_web: web() }, sources) as Exec).rechercher_web!.execute({ query }, {});
    const out = await runStream(
      [
        c({ type: "tool-input-start", toolCallId: "w1", toolName: "rechercher_web" }),
        c({ type: "tool-input-available", toolCallId: "w1", toolName: "rechercher_web", input: { query } }),
        c({ type: "tool-output-available", toolCallId: "w1", output }),
        ...partChunks("text", ["Le préavis est de 2 mois (article L. 9999-1)."]),
      ],
      { sources },
    );
    expect(joined(out, "text")).not.toMatch(/9999|2 mois/);
    const seed = historySources([{ role: "assistant", parts: [{ type: "tool-rechercher_web", toolCallId: "w1", input: { query }, output }] }]);
    expect(joined(await runStream(partChunks("text", ["Voir L. 9999-1 : 2 mois."]), { seedSources: seed }), "text")).not.toMatch(/9999|2 mois/);
  });
});

describe("A1 : recopie normalisée", () => {
  const read = (output: unknown) =>
    ({ lire_piece: tool({ description: "r", inputSchema: z.object({ piece: z.string() }), execute: () => output }) }) satisfies ToolSet;
  const synth = (output: unknown) =>
    ({ rechercher_web: tool({ description: "r", inputSchema: z.object({ query: z.string() }), execute: () => output }) }) satisfies ToolSet;
  const ANSWER = "Voir L. 9999-1 : 3 mois.";

  const cases: Array<[string, ToolSet, string, unknown]> = [
    ["double espace (lecture)", read({ note: "Résultats pour L. 9999-1 3 mois" }), "L. 9999-1  3 mois", ""],
    ["NBSP (lecture)", read({ note: "Résultats pour L. 9999-1 3 mois" }), "L. 9999-1 3 mois", ""],
    ["casse et blancs (lecture)", read({ note: "Résultats pour l.   9999-1\t3 MOIS" }), "L. 9999-1 3 mois", ""],
    ["sous-ensemble (synthèse)", synth({ note: "terme: L. 9999-1 ; durée: 3 mois" }), "préavis L. 9999-1 3 mois", ""],
    ["forme normalisée (synthèse)", synth({ note: "Résultats pour l9999-1 trois mois" }), "L. 9999-1 3 mois", ""],
  ];
  for (const [name, tools, arg] of cases) {
    it(name, async () => {
      const sources = createCitationSources("");
      const key = Object.keys(tools)[0]!;
      await (guardTools(tools, sources) as Exec)[key]!.execute(key === "lire_piece" ? { piece: arg } : { query: arg }, {});
      expect(await answerWith(sources, ANSWER)).not.toMatch(/9999|3 mois/);
    });
  }

  it("synthèse : un élément absent de l'entrée reste une source", async () => {
    const sources = createCitationSources("");
    await (guardTools(synth({ note: "Le délai est de 15 jours (art. L. 1234-1)." }), sources) as Exec).rechercher_web!.execute(
      { query: "délai préavis L. 9999-1" },
      {},
    );
    expect(await answerWith(sources, "Le délai est de 15 jours (L. 1234-1).")).toBe("Le délai est de 15 jours (L. 1234-1).");
  });
});

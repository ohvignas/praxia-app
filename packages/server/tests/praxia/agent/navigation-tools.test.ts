// Outils de navigation de l'assistant (plan 02 t2, PR 5) : exposés seulement avec la bibliothèque en ligne ; seuls des
// termes de recherche courts (≤ 120 caractères) ou des identifiants partent, jamais la phrase de l'avocat.
import { describe, expect, it, vi } from "vitest";
import { buildAgentTools, LEGAL_QUERY_MAX_CHARS } from "../../../src/api/v1/praxia/agent/tools";
import type { AgentToolDeps, LegalNavigationDeps } from "../../../src/api/v1/praxia/agent/tool-deps";
import { LEGAL_LIBRARY_TOOLS, READ_TOOL_NAMES, toolProof } from "../../../src/api/v1/praxia/agent/citation-sources";
import { unverifiedLegalNotice } from "../../../src/api/v1/praxia/agent/answer-guard";

type ToolLike = { execute: (args: Record<string, unknown>) => Promise<unknown> };
const asTool = (t: unknown): ToolLike => t as ToolLike;

const NAMES = ["resoudre_reference", "chercher_lot_juridique", "lire_documents", "citations_article"] as const;

function nav(): LegalNavigationDeps {
  return {
    resolveReference: vi.fn().mockResolvedValue({ count: 0, results: [] }),
    searchBatch: vi.fn().mockResolvedValue({ results: [] }),
    readDocuments: vi.fn().mockResolvedValue({ documents: [], notFound: [] }),
    citations: vi.fn().mockResolvedValue({ direction: "in", truncated: false, results: [] }),
  };
}
const base = (over: Partial<AgentToolDeps> = {}): AgentToolDeps =>
  ({
    searchDossiers: vi.fn(), createDossier: vi.fn(), createDocument: vi.fn(), getCaseBrief: vi.fn(),
    searchCurrentCasePieces: vi.fn(), readCasePiece: vi.fn(), ...over,
  });

describe("outils de navigation", () => {
  it("absents sans bibliothèque en ligne ; présents avec", () => {
    const without = buildAgentTools(base());
    for (const n of NAMES) expect(without).not.toHaveProperty(n);
    const withNav = buildAgentTools(base({ legalNavigation: nav() }));
    for (const n of NAMES) expect(withNav).toHaveProperty(n);
  });

  it("resoudre_reference : > 120 caractères ou vide ⇒ refusé sans envoi", async () => {
    const n = nav();
    const tools = buildAgentTools(base({ legalNavigation: n }));
    const long = (await asTool(tools.resoudre_reference).execute({ reference: "a".repeat(LEGAL_QUERY_MAX_CHARS + 1) })) as { error: string };
    expect(long.error).toBe("requete_trop_longue");
    expect(((await asTool(tools.resoudre_reference).execute({ reference: "  " })) as { error: string }).error).toBe("requete_vide");
    expect(n.resolveReference).not.toHaveBeenCalled();
    await asTool(tools.resoudre_reference).execute({ reference: " article L1234-5 du code du travail " });
    expect(n.resolveReference).toHaveBeenCalledWith({ reference: "article L1234-5 du code du travail" });
  });

  it("chercher_lot_juridique : un seul terme trop long ⇒ tout le lot refusé, rien n'est envoyé", async () => {
    const n = nav();
    const tools = buildAgentTools(base({ legalNavigation: n }));
    const out = (await asTool(tools.chercher_lot_juridique).execute({ requetes: ["faute grave", "x".repeat(121)] })) as { error: string };
    expect(out.error).toBe("requete_trop_longue");
    expect(n.searchBatch).not.toHaveBeenCalled();
    await asTool(tools.chercher_lot_juridique).execute({ requetes: ["faute grave", "préavis"], limit: 3 });
    expect(n.searchBatch).toHaveBeenCalledWith({ queries: ["faute grave", "préavis"], limit: 3 });
  });

  it("lire_documents et citations_article : passent identifiants et direction (défaut : entrantes)", async () => {
    const n = nav();
    const tools = buildAgentTools(base({ legalNavigation: n }));
    await asTool(tools.lire_documents).execute({ ids: [{ scheme: "legiarti", value: "LEGIARTI000006900848" }] });
    expect(n.readDocuments).toHaveBeenCalledWith({ ids: [{ scheme: "legiarti", value: "LEGIARTI000006900848" }] });
    await asTool(tools.citations_article).execute({ id: "legi:LEGIARTI000006900848" });
    expect(n.citations).toHaveBeenCalledWith({ id: "legi:LEGIARTI000006900848", direction: "in" });
  });

  it("une exception de la dépendance ne casse pas le tour", async () => {
    const n = { ...nav(), citations: vi.fn().mockRejectedValue(new Error("boom")) };
    const tools = buildAgentTools(base({ legalNavigation: n }));
    const out = (await asTool(tools.citations_article).execute({ id: "legi:LEGIARTI000006900848" })) as { error: string };
    expect(out.error).toMatch(/indisponible/);
    expect(JSON.stringify(out)).not.toContain("boom");
  });
});

describe("sources des citations et avertissement", () => {
  it("les quatre outils sont des outils de lecture de la bibliothèque (sortie = source)", () => {
    for (const n of NAMES) {
      expect(READ_TOOL_NAMES.has(n)).toBe(true);
      expect(LEGAL_LIBRARY_TOOLS.has(n)).toBe(true);
    }
  });

  it("lire_documents : le texte de chaque document ne prouve que ce document (comme lire_article)", () => {
    const proof = toolProof(
      { documents: [{ id: "x", citation: "C. trav., art. L1234-5", title: "Article L1234-5", text: "Préavis de deux mois.", url: "https://x", notice: "1er mai 2008" }] },
      { ids: [] },
      "lire_documents",
    );
    expect(proof).toEqual([{ scope: expect.any(Array) as unknown[], text: "Préavis de deux mois." }]);
    expect(JSON.stringify(proof)).not.toContain("1er mai 2008");
  });

  it("lire_documents : les noms de schéma de l'entrée ne mutilent pas le texte lu (« nor » dans « honoraires »)", () => {
    const proof = toolProof(
      { documents: [{ citation: "C. trav., art. L1234-5", title: "Article L1234-5", text: "Les honoraires sont fixés." }] },
      { ids: [{ scheme: "nor", value: "MTRT0800001D" }] },
      "lire_documents",
    );
    expect(proof).toEqual([{ scope: expect.any(Array) as unknown[], text: "Les honoraires sont fixés." }]);
  });

  it("lire_documents : une valeur courte (IDCC « 16 ») ne retire pas ces chiffres du texte lu", () => {
    const proof = toolProof(
      { documents: [{ citation: "C. trav., art. L1235-16", title: "Article L1235-16", text: "Voir l'article L. 1235-16." }] },
      { ids: [{ scheme: "idcc", value: "16" }] },
      "lire_documents",
    );
    expect(proof).toEqual([{ scope: expect.any(Array) as unknown[], text: "Voir l'article L. 1235-16." }]);
  });

  it("un tour avec un outil de recherche de la bibliothèque n'ajoute pas l'avertissement « à confirmer »", () => {
    for (const n of ["resoudre_reference", "chercher_lot_juridique"]) {
      expect(unverifiedLegalNotice({ question: "délai de préavis ?", text: "Le délai est de deux mois (L1234-1).", toolNames: [n] })).toBeNull();
    }
  });
});

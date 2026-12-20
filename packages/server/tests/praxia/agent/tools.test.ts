import { describe, it, expect, vi } from "vitest";
import { buildAgentTools, LEGAL_QUERY_MAX_CHARS, omitNavigationTools } from "../../../src/api/v1/praxia/agent/tools";
import type { AgentToolDeps } from "../../../src/api/v1/praxia/agent/tool-deps";

/** Accès typé à un outil AI SDK pour les tests (évite `any`). */
type ToolLike = {
  needsApproval?: boolean;
  execute: (args: Record<string, unknown>) => Promise<unknown>;
};
const asTool = (t: unknown): ToolLike => t as ToolLike;

function fakeDeps(over: Partial<AgentToolDeps> = {}): AgentToolDeps {
  return {
    searchDossiers: vi.fn().mockResolvedValue([
      { id: "d1", title: "Dupont c/ Martin", snippet: "bail commercial" },
    ]),
    createDossier: vi.fn().mockResolvedValue({ id: "d2", title: "Nouveau" }),
    createDocument: vi.fn().mockResolvedValue({
      id: "doc1",
      dossierId: "d2",
      title: "Assignation",
      preview: "…",
    }),
    getCaseBrief: vi.fn().mockResolvedValue({
      empty: false,
      text: "Affaire ouverte.\nRéférence : AFF-1",
      emptyPieces: false,
      unknownClient: false,
    }),
    searchCurrentCasePieces: vi.fn().mockResolvedValue({ count: 0, results: [] }),
    readCasePiece: vi.fn().mockResolvedValue({
      found: true,
      documentId: "doc-1",
      sourceLabel: "lettre-licenciement.txt",
      part: 1,
      partCount: 1,
      text: "Nous vous licencions pour les faits suivants : 1. …",
      citation: "[Pièce: lettre-licenciement.txt]",
      truncated: false,
    }),
    ...over,
  };
}

describe("buildAgentTools", () => {
  it("expose les outils cœur dont consulter_affaire et chercher_dans_ce_dossier", () => {
    const tools = buildAgentTools(fakeDeps());
    expect(Object.keys(tools).sort()).toEqual([
      "chercher_dans_ce_dossier",
      "chercher_dossier",
      "consulter_affaire",
      "creer_document",
      "creer_dossier",
      "lire_piece",
    ]);
  });

  it("lire_piece renvoie le texte d'une pièce avec sa citation et documentId", async () => {
    const deps = fakeDeps();
    const tools = buildAgentTools(deps, { caseId: "c1" });
    const out = (await asTool(tools.lire_piece).execute({ piece: "lettre-licenciement.txt" })) as Record<string, unknown>;
    expect(deps.readCasePiece).toHaveBeenCalledWith({ caseId: "c1", piece: "lettre-licenciement.txt" });
    expect(out).toMatchObject({
      found: true,
      documentId: "doc-1",
      sourceLabel: "lettre-licenciement.txt",
      part: 1,
      citation: "[Pièce: lettre-licenciement.txt]",
    });
    expect(String(out.text)).toContain("pour les faits suivants");
  });

  it("lire_piece transmet la partie demandée (pièce volumineuse)", async () => {
    const deps = fakeDeps({
      readCasePiece: vi.fn().mockResolvedValue({
        found: true, documentId: "doc-2", sourceLabel: "gros.pdf", part: 2, partCount: 4,
        text: "x".repeat(6000), citation: "[Pièce: gros.pdf]", truncated: false,
      }),
    });
    const tools = buildAgentTools(deps, { caseId: "c1" });
    const out = (await asTool(tools.lire_piece).execute({ piece: "gros.pdf", partie: 2 })) as Record<string, unknown>;
    expect(deps.readCasePiece).toHaveBeenCalledWith({ caseId: "c1", piece: "gros.pdf", part: 2 });
    expect(out).toMatchObject({ found: true, part: 2, partCount: 4 });
    expect(String(out.text).length).toBeLessThanOrEqual(6000);
  });

  it("lire_piece sur pièce sans texte : le dit, sans inventer", async () => {
    const deps = fakeDeps({
      readCasePiece: vi.fn().mockResolvedValue({
        found: true, documentId: "doc-3", sourceLabel: "scan.pdf", part: 1, partCount: 1,
        text: "", citation: "[Pièce: scan.pdf]", truncated: false,
      }),
    });
    const tools = buildAgentTools(deps, { caseId: "c1" });
    const out = await asTool(tools.lire_piece).execute({ piece: "scan.pdf" });
    expect(out).toMatchObject({
      found: true,
      text: "",
      notice: "Le texte de cette pièce n'a pas pu être lu (document scanné ?).",
    });
  });

  it("lire_piece sur pièce tronquée : prévient que la fin n'est pas disponible", async () => {
    const deps = fakeDeps({
      readCasePiece: vi.fn().mockResolvedValue({
        found: true, documentId: "doc-4", sourceLabel: "enorme.txt", part: 34, partCount: 34,
        text: "fin", citation: "[Pièce: enorme.txt]", truncated: true,
      }),
    });
    const tools = buildAgentTools(deps, { caseId: "c1" });
    const out = (await asTool(tools.lire_piece).execute({ piece: "enorme.txt", partie: 34 })) as { notice?: string };
    expect(out.notice).toContain("la fin n'a pas pu être lue");
  });

  it("lire_piece sur pièce inconnue : renvoie la liste des pièces disponibles", async () => {
    const answer = {
      found: false,
      message: "Aucune pièce ne correspond à « contrat.pdf ».",
      available: ["convocation-prudhommes.txt", "lettre-licenciement.txt"],
    };
    const tools = buildAgentTools(fakeDeps({ readCasePiece: vi.fn().mockResolvedValue(answer) }), { caseId: "c1" });
    expect(await asTool(tools.lire_piece).execute({ piece: "contrat.pdf" })).toEqual(answer);
  });

  it("lire_piece sans affaire ouverte : no_open_case, sans appeler la dep", async () => {
    const deps = fakeDeps();
    const tools = buildAgentTools(deps);
    const out = (await asTool(tools.lire_piece).execute({ piece: "x.pdf" })) as { reason?: string };
    expect(out.reason).toBe("no_open_case");
    expect(deps.readCasePiece).not.toHaveBeenCalled();
  });

  it("omitNavigationTools retire ouvrir_dossier/ouvrir_pieces seulement quand un dossier est ouvert", () => {
    const set = { ouvrir_dossier: {}, ouvrir_pieces: {}, lire_piece: {} } as never;
    expect(Object.keys(omitNavigationTools(set, { caseId: "c1" }))).toEqual(["lire_piece"]);
    expect(Object.keys(omitNavigationTools(set, {})).sort()).toEqual(["lire_piece", "ouvrir_dossier", "ouvrir_pieces"]);
  });

  it("consulter_affaire sans scope renvoie no_open_case sans appeler la dep", async () => {
    const deps = fakeDeps();
    const tools = buildAgentTools(deps);
    const out = (await asTool(tools.consulter_affaire).execute({})) as { reason?: string };
    expect(out.reason).toBe("no_open_case");
    expect(deps.getCaseBrief).not.toHaveBeenCalled();
  });

  it("consulter_affaire avec scope appelle getCaseBrief(caseId)", async () => {
    const deps = fakeDeps();
    const tools = buildAgentTools(deps, { caseId: "c1" });
    const out = (await asTool(tools.consulter_affaire).execute({})) as { text?: string };
    expect(deps.getCaseBrief).toHaveBeenCalledWith({ caseId: "c1" });
    expect(out.text).toContain("AFF-1");
  });

  it("chercher_dans_ce_dossier sans scope : no_open_case, pas de retrieve", async () => {
    const deps = fakeDeps();
    const tools = buildAgentTools(deps);
    const out = (await asTool(tools.chercher_dans_ce_dossier).execute({ query: "montant" })) as {
      reason?: string;
    };
    expect(out.reason).toBe("no_open_case");
    expect(deps.searchCurrentCasePieces).not.toHaveBeenCalled();
  });

  it("chercher_dans_ce_dossier avec scope appelle le RAG du caseId", async () => {
    const deps = fakeDeps({
      searchCurrentCasePieces: vi.fn().mockResolvedValue({
        count: 1,
        results: [
          {
            sourceLabel: "Facture.pdf",
            pageRange: "2",
            headingPath: [],
            snippet: "12 450,00 €",
            citation: "[Pièce: Facture.pdf — p. 2]",
          },
        ],
      }),
    });
    const tools = buildAgentTools(deps, { caseId: "c1" });
    const out = (await asTool(tools.chercher_dans_ce_dossier).execute({
      query: "montant",
    })) as { count: number; results: { citation: string }[] };
    expect(deps.searchCurrentCasePieces).toHaveBeenCalledWith({
      caseId: "c1",
      query: "montant",
      limit: 5,
    });
    expect(out.count).toBe(1);
    expect(out.results[0]?.citation).toContain("Facture.pdf");
  });

  it("n'expose PAS chercher_bibliotheque_juridique sans deps.searchLegalLibrary", () => {
    const tools = buildAgentTools(fakeDeps());
    expect(tools).not.toHaveProperty("chercher_bibliotheque_juridique");
  });

  it("expose chercher_bibliotheque_juridique (RAG legal) quand le pack est en portée", async () => {
    const searchLegalLibrary = vi.fn().mockResolvedValue([
      {
        citation: "Code civil, art. 1103",
        title: "Code civil - Article 1103",
        snippet: "Les contrats légalement formés…",
        url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
      },
    ]);
    const tools = buildAgentTools(fakeDeps({ searchLegalLibrary }));
    expect(tools).toHaveProperty("chercher_bibliotheque_juridique");
    const out = (await asTool(tools.chercher_bibliotheque_juridique).execute({
      query: "force obligatoire",
    })) as { count: number; results: { citation: string }[] };
    expect(searchLegalLibrary).toHaveBeenCalledWith({ query: "force obligatoire", limit: 5 });
    expect(out.count).toBe(1);
    expect(out.results[0]?.citation).toBe("Code civil, art. 1103");
  });

  describe("chercher_bibliotheque_juridique : termes de recherche seulement (120 caractères)", () => {
    const search = () => vi.fn().mockResolvedValue([]);

    it("refuse une requête de plus de 120 caractères sans rien envoyer", async () => {
      const searchLegalLibrary = search();
      const tools = buildAgentTools(fakeDeps({ searchLegalLibrary }));
      const query = "a".repeat(LEGAL_QUERY_MAX_CHARS + 1);
      const out = (await asTool(tools.chercher_bibliotheque_juridique).execute({ query })) as Record<string, unknown>;
      expect(searchLegalLibrary).not.toHaveBeenCalled();
      expect(out).toEqual({
        error: "requete_trop_longue",
        message:
          "Reformule en quelques termes juridiques (notion, article, arrêt), 120 caractères au plus, sans fait du dossier.",
      });
    });

    it("mesure la longueur sans les espaces de bord", async () => {
      const searchLegalLibrary = search();
      const tools = buildAgentTools(fakeDeps({ searchLegalLibrary }));
      await asTool(tools.chercher_bibliotheque_juridique).execute({ query: `   ${"a".repeat(120)}   ` });
      expect(searchLegalLibrary).toHaveBeenCalledTimes(1);
    });

    it("envoie des termes courts tels quels", async () => {
      const searchLegalLibrary = search();
      const tools = buildAgentTools(fakeDeps({ searchLegalLibrary }));
      await asTool(tools.chercher_bibliotheque_juridique).execute({ query: "préavis démission cadre convention Syntec" });
      expect(searchLegalLibrary).toHaveBeenCalledTimes(1);
      expect(searchLegalLibrary).toHaveBeenCalledWith({ query: "préavis démission cadre convention Syntec", limit: 5 });
    });

    it("accepte une requête de 120 caractères tout juste", async () => {
      expect(LEGAL_QUERY_MAX_CHARS).toBe(120);
      const searchLegalLibrary = search();
      const tools = buildAgentTools(fakeDeps({ searchLegalLibrary }));
      const query = "b".repeat(120);
      await asTool(tools.chercher_bibliotheque_juridique).execute({ query });
      expect(searchLegalLibrary).toHaveBeenCalledWith({ query, limit: 5 });
    });

    it.each(["", "   "])("refuse une requête vide (%j) sans rien envoyer", async (query) => {
      const searchLegalLibrary = search();
      const tools = buildAgentTools(fakeDeps({ searchLegalLibrary }));
      const out = (await asTool(tools.chercher_bibliotheque_juridique).execute({ query })) as Record<string, unknown>;
      expect(searchLegalLibrary).not.toHaveBeenCalled();
      expect(out).toEqual({
        error: "requete_vide",
        message: "Donne quelques termes juridiques à chercher (notion, article, arrêt).",
      });
    });

    it("annonce la limite dans la description du champ query", () => {
      const tools = buildAgentTools(fakeDeps({ searchLegalLibrary: search() }));
      const schema = (tools.chercher_bibliotheque_juridique as unknown as { inputSchema: { shape: { query: { description?: string } } } })
        .inputSchema;
      expect(schema.shape.query.description).toContain("120 caractères au plus");
    });
  });

  it("chercher_dossier (lecture) n'exige pas d'approbation et exécute", async () => {
    const deps = fakeDeps();
    const tools = buildAgentTools(deps);
    expect(asTool(tools.chercher_dossier).needsApproval).toBeFalsy();
    const out = (await asTool(tools.chercher_dossier).execute({ query: "bail" })) as {
      results: { title: string }[];
    };
    expect(deps.searchDossiers).toHaveBeenCalledWith({ query: "bail", limit: 5 });
    expect(out.results[0]?.title).toBe("Dupont c/ Martin");
  });

  it("creer_dossier exécute la création via deps", async () => {
    const deps = fakeDeps();
    const tools = buildAgentTools(deps);
    const out = (await asTool(tools.creer_dossier).execute({ title: "Dupont c/ Martin" })) as {
      dossierId: string;
    };
    expect(deps.createDossier).toHaveBeenCalledWith({ title: "Dupont c/ Martin" });
    expect(out.dossierId).toBe("d2");
  });

  it("creer_document utilise le dossier du scope par défaut quand dossierId est omis", async () => {
    const deps = fakeDeps();
    const tools = buildAgentTools(deps, { caseId: "current-case" });
    await asTool(tools.creer_document).execute({ title: "Note", body: "Texte" });
    expect(deps.createDocument).toHaveBeenCalledWith({
      dossierId: "current-case",
      title: "Note",
      body: "Texte",
    });
  });

  it("creer_document échoue proprement sans dossier cible", async () => {
    const deps = fakeDeps();
    const tools = buildAgentTools(deps); // pas de scope
    await expect(asTool(tools.creer_document).execute({ title: "Note", body: "Texte" })).rejects.toThrow(
      /dossier/i,
    );
  });

  it("expose les tools email quand les deps sont câblées, avec envoyer_email sous approbation", () => {
    const tools = buildAgentTools(
      fakeDeps({
        searchEmails: vi.fn().mockResolvedValue([]),
        readEmailThread: vi.fn().mockResolvedValue(null),
        sendEmail: vi.fn().mockResolvedValue({ ok: true }),
      }),
    ) as Record<string, unknown>;
    expect(Object.keys(tools)).toEqual(
      expect.arrayContaining(["chercher_emails", "lire_fil_email", "envoyer_email"]),
    );
    expect(asTool(tools.chercher_emails).needsApproval).toBeFalsy();
    expect(asTool(tools.lire_fil_email).needsApproval).toBeFalsy();
    expect(asTool(tools.envoyer_email).needsApproval).toBe(true);
  });

  it("n'expose PAS les tools email sans deps (pas de store mail)", () => {
    const tools = buildAgentTools(fakeDeps());
    expect(Object.keys(tools)).not.toContain("chercher_emails");
    expect(Object.keys(tools)).not.toContain("lire_fil_email");
    expect(Object.keys(tools)).not.toContain("envoyer_email");
  });

  it("chercher_emails renvoie les résultats de la dep", async () => {
    const hits = [
      {
        threadId: "t1",
        subject: "PV audit",
        snippet: "à signer",
        from: "auditeur@x.fr",
        date: "2026-06-09T15:11:24.000Z",
        unread: true,
      },
    ];
    const searchEmails = vi.fn().mockResolvedValue(hits);
    const tools = buildAgentTools(fakeDeps({ searchEmails })) as Record<string, unknown>;
    const out = await asTool(tools.chercher_emails).execute({ query: "audit", limit: 5 });
    expect(searchEmails).toHaveBeenCalledWith({ query: "audit", limit: 5 });
    expect(out).toEqual({ count: 1, results: hits });
  });

  it("lire_fil_email renvoie le détail du fil, ou une erreur explicite si introuvable", async () => {
    const detail = {
      subject: "PV audit",
      messages: [{ from: "auditeur@x.fr", date: "2026-06-09T15:11:24.000Z", text: "Bonjour…" }],
    };
    const readEmailThread = vi.fn().mockResolvedValue(detail);
    const tools = buildAgentTools(fakeDeps({ readEmailThread })) as Record<string, unknown>;
    const out = await asTool(tools.lire_fil_email).execute({ threadId: "t1" });
    expect(readEmailThread).toHaveBeenCalledWith({ threadId: "t1" });
    expect(out).toEqual(detail);

    readEmailThread.mockResolvedValueOnce(null);
    const missing = await asTool(tools.lire_fil_email).execute({ threadId: "absent" });
    expect(missing).toEqual({ error: "Fil introuvable." });
  });

  it("envoyer_email appelle deps.sendEmail et renvoie { sent: true, to, subject }", async () => {
    const sendEmail = vi.fn().mockResolvedValue({ ok: true });
    const tools = buildAgentTools(fakeDeps({ sendEmail })) as Record<string, unknown>;
    const out = await asTool(tools.envoyer_email).execute({
      to: ["client@x.fr"],
      subject: "Suite audit",
      text: "Bonjour, veuillez trouver…",
    });
    expect(sendEmail).toHaveBeenCalledWith({
      to: ["client@x.fr"],
      subject: "Suite audit",
      text: "Bonjour, veuillez trouver…",
    });
    expect(out).toEqual({ sent: true, to: ["client@x.fr"], subject: "Suite audit" });
  });
});

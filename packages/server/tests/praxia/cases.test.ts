import { describe, expect, it, vi } from "vitest";

import {
  handleCaseAudit,
  handleCreateCase,
  handleDeleteCaseDocument,
  handleGetCase,
  handleGetCaseDocumentContent,
  handleImportCaseDocuments,
  handleListCases,
  handleListCaseDocuments,
  handleUpdateCase,
} from "../../src/api/v1/praxia/cases/handlers.js";
import { createImportGrantStore } from "../../src/api/v1/praxia/cases/import-grants.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

describe("handleCreateCase", () => {
  it("201 + cabinet_id et created_by_id forwardés au store", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleCreateCase(
      { reference: "REF-1", client_name: "X" },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.status).toBe(201);
    const arg = ctx.cases.create.mock.calls[0]?.[0] as { cabinet_id: string; created_by_id: number };
    expect(arg.cabinet_id).toBe("cab-1");
    expect(arg.created_by_id).toBe(42);
  });

  it("201 quand le dossier contient seulement reference et client_name", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleCreateCase(
      { reference: "DUP-2026-001", client_name: "Dupont de Ligonesse" },
      "valid-token",
      ctx,
    );

    expect(r.ok).toBe(true);
    if (r.ok) expect(r.status).toBe(201);

    const arg = ctx.cases.create.mock.calls[0]?.[0] as {
      reference: string;
      client_name: string;
      jurisdiction_id: string | null;
      matter: string;
      sensitivity: string;
    };
    expect(arg.reference).toBe("DUP-2026-001");
    expect(arg.client_name).toBe("Dupont de Ligonesse");
    expect(arg.jurisdiction_id).toBeNull();
    expect(arg.matter).toBe("");
    expect(arg.sensitivity).toBe("medium");
  });

  it("stocke la juridiction choisie pour le dossier", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleCreateCase(
      { reference: "DUP-2026-001", client_name: "Client", jurisdiction_id: "FR" },
      "valid-token",
      ctx,
    );

    expect(r.ok).toBe(true);
    const arg = ctx.cases.create.mock.calls[0]?.[0] as { jurisdiction_id: string | null };
    expect(arg.jurisdiction_id).toBe("FR");
  });

  it("400 si reference manquante", async () => {
    const r = await handleCreateCase({ client_name: "X" }, "valid-token", makePraxiaCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("400 si le client fournit matter ou sensitivity", async () => {
    const r = await handleCreateCase(
      { reference: "REF-1", client_name: "X", matter: "Override", sensitivity: "high" },
      "valid-token",
      makePraxiaCtx(),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("400 si opposing_counsel dépasse 255 caractères", async () => {
    const r = await handleCreateCase(
      { reference: "REF-1", client_name: "X", opposing_counsel: "a".repeat(256) },
      "valid-token",
      makePraxiaCtx(),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("transmet opposing_counsel (rogné) au store", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleCreateCase(
      { reference: "REF-1", client_name: "X", opposing_counsel: "  Me Martin " },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    const arg = ctx.cases.create.mock.calls[0]?.[0] as { opposing_counsel: string | null };
    expect(arg.opposing_counsel).toBe("Me Martin");
  });

  it("401 sans token", async () => {
    const r = await handleCreateCase(
      { reference: "X", client_name: "Y" },
      null,
      makePraxiaCtx(),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("create case with explicit client_id", async () => {
    const ctx = makePraxiaCtx();
    const client = ctx.clients.create({
      cabinet_id: "cab-1",
      name: "Dupont SA",
      contact: null,
      kind: "company",
      emails: [],
    });
    const r = await handleCreateCase(
      { reference: "AFF-2026-001", client_name: "Dupont SA", client_id: client.id },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body.client_id).toBe(client.id);
  });

  it("201 pour le payload exact du dialog (réf auto + client seed slug)", async () => {
    const ctx = makePraxiaCtx();
    // NewCaseDialog envoie uniquement ces 3 champs. Les clients seed ont des
    // ids slug (`seed-client-bernard`), pas des UUID.
    const dialogPayload = {
      reference: "AFF-2026-0001",
      client_name: "Société Bernard SARL",
      client_id: "seed-client-bernard",
    };
    const r = await handleCreateCase(dialogPayload, "valid-token", ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.status).toBe(201);
    const arg = ctx.cases.create.mock.calls[0]?.[0] as {
      reference: string;
      client_name: string;
      client_id?: string;
      matter: string;
    };
    expect(arg.reference).toBe("AFF-2026-0001");
    expect(arg.client_name).toBe("Société Bernard SARL");
    expect(arg.client_id).toBe("seed-client-bernard");
    expect(arg.matter).toBe("");
  });
});

describe("handleListCases", () => {
  it("retourne la liste paginée", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleListCases({ limit: 10 }, "valid-token", ctx, { dataDir: "/tmp" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body.data).toHaveLength(1);
      expect(r.body.next_cursor).toBeNull();
    }
  });

  it("forwarde isAdmin au store", async () => {
    const ctx = makePraxiaCtx({ userId: 1, cabinetId: "cab-1", isAdmin: true });
    await handleListCases({}, "valid-token", ctx, { dataDir: "/tmp" });
    const arg = ctx.cases.list.mock.calls[0]?.[0] as { isAdmin: boolean };
    expect(arg.isAdmin).toBe(true);
  });
});

describe("handleGetCase", () => {
  it("200 si trouvé", async () => {
    const r = await handleGetCase(SAMPLE_CASE.id, "valid-token", makePraxiaCtx(), { dataDir: "/tmp" });
    expect(r.ok).toBe(true);
  });

  it("accepte un slug AnythingLLM comme identifiant de dossier", async () => {
    const ctx = makePraxiaCtx();
    ctx.cases.get.mockResolvedValueOnce({ ...SAMPLE_CASE, id: "praxia_case_dup-2026-001" });

    const r = await handleGetCase("praxia_case_dup-2026-001", "valid-token", ctx, { dataDir: "/tmp" });

    expect(r.ok).toBe(true);
    expect(ctx.cases.get).toHaveBeenCalledWith({ id: "praxia_case_dup-2026-001", cabinet_id: "cab-1" });
  });

  it("404 si pas trouvé", async () => {
    const r = await handleGetCase("00000000-0000-0000-0000-999999999999", "valid-token", makePraxiaCtx(), { dataDir: "/tmp" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(404);
  });

  it("400 si id mal formé", async () => {
    const r = await handleGetCase("..", "valid-token", makePraxiaCtx(), { dataDir: "/tmp" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });
});

describe("handleCaseAudit", () => {
  it("404 si case inexistant", async () => {
    const r = await handleCaseAudit("00000000-0000-0000-0000-999999999999", 10, "valid-token", makePraxiaCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(404);
  });

  it("200 + entries pour case existant", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleCaseAudit(SAMPLE_CASE.id, 5, "valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.data).toHaveLength(1);
    const arg = ctx.cases.audit.mock.calls[0]?.[0] as { limit: number };
    expect(arg.limit).toBe(5);
  });

  it("clamp limit à 500 max", async () => {
    const ctx = makePraxiaCtx();
    await handleCaseAudit(SAMPLE_CASE.id, 999, "valid-token", ctx);
    const arg = ctx.cases.audit.mock.calls[0]?.[0] as { limit: number };
    expect(arg.limit).toBe(500);
  });
});

describe("case document handlers", () => {
  it("liste les documents réels d'un dossier", async () => {
    const ctx = makePraxiaCtx();
    const documents = {
      list: vi.fn(() => Promise.resolve({ data: [] })),
    };

    const r = await handleListCaseDocuments(SAMPLE_CASE.id, "valid-token", ctx, {
      dataDir: "/tmp/praxia",
      documents,
    });

    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.data).toEqual([]);
    expect(documents.list).toHaveBeenCalledWith({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      dataDir: "/tmp/praxia",
      cases: ctx.cases,
    });
  });

  it("valide source_paths avant import", async () => {
    const r = await handleImportCaseDocuments(SAMPLE_CASE.id, {}, "valid-token", makePraxiaCtx(), {
      dataDir: "/tmp/praxia",
      documents: {
        import: vi.fn(),
      },
    });

    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("importe via le service document avec le cabinet authentifié", async () => {
    const ctx = makePraxiaCtx();
    const sourcePaths = ["/tmp/piece.txt"];
    const importGrants = createImportGrantStore({ now: () => 1_000 });
    const documents = {
      import: vi.fn(() => Promise.resolve({ data: [] })),
    };

    const r = await handleImportCaseDocuments(
      SAMPLE_CASE.id,
      { source_paths: sourcePaths, import_grant: importGrants.issue(sourcePaths) },
      "valid-token",
      ctx,
      { dataDir: "/tmp/praxia", documents, importGrants },
    );

    expect(r.ok).toBe(true);
    expect(documents.import).toHaveBeenCalledWith({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: ["/tmp/piece.txt"],
      dataDir: "/tmp/praxia",
      cases: ctx.cases,
      audit: ctx.audit,
      userId: 42,
    });
  });

  it("renvoie le contenu normalisé via le service document", async () => {
    const ctx = makePraxiaCtx();
    const documents = {
      content: vi.fn(() =>
        Promise.resolve({
          documentId: "abc",
          format: "markdown" as const,
          content: "# Contrat\n\nClause 1.",
          truncated: false,
        }),
      ),
    };

    const r = await handleGetCaseDocumentContent(SAMPLE_CASE.id, "abc", "valid-token", ctx, {
      dataDir: "/tmp/praxia",
      documents,
    });

    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.content).toBe("# Contrat\n\nClause 1.");
    expect(documents.content).toHaveBeenCalledWith({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      documentId: "abc",
      dataDir: "/tmp/praxia",
      cases: ctx.cases,
    });
  });

  it("400 si documentId mal formé pour le contenu", async () => {
    const r = await handleGetCaseDocumentContent(SAMPLE_CASE.id, "..", "valid-token", makePraxiaCtx(), {
      dataDir: "/tmp/praxia",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("supprime via le service document", async () => {
    const ctx = makePraxiaCtx();
    const documents = {
      remove: vi.fn(() => Promise.resolve({ removed: true as const })),
    };

    const r = await handleDeleteCaseDocument(SAMPLE_CASE.id, "doc-1", "valid-token", ctx, {
      dataDir: "/tmp/praxia",
      documents,
    });

    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body).toEqual({ removed: true });
    expect(documents.remove).toHaveBeenCalledWith({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      documentId: "doc-1",
      dataDir: "/tmp/praxia",
      cases: ctx.cases,
    });
  });
});

describe("handleUpdateCase — clôture", () => {
  it("transmet motif et date de conservation au store lors du passage en closed", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleUpdateCase(
      SAMPLE_CASE.id,
      { workflow_status: "closed", closure_reason: "Jugement rendu", retain_until: "2099-11-14" },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    const arg = ctx.cases.updateWorkflowStatus.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(arg.workflow_status).toBe("closed");
    expect(arg.closure_reason).toBe("Jugement rendu");
    expect(arg.retain_until).toBe("2099-11-14");
  });

  it("retain_until antérieur à la date de clôture → 400, store non appelé", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleUpdateCase(
      SAMPLE_CASE.id,
      { workflow_status: "closed", closure_reason: "x", retain_until: "2020-01-01" },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
    expect(ctx.cases.updateWorkflowStatus).not.toHaveBeenCalled();
  });

  it("motif ou date de conservation sans passage en closed → 400", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleUpdateCase(
      SAMPLE_CASE.id,
      { workflow_status: "active", closure_reason: "x" },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("date de conservation impossible (2031-13-45) → 400", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleUpdateCase(
      SAMPLE_CASE.id,
      { workflow_status: "closed", retain_until: "2031-13-45" },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
    expect(ctx.cases.updateWorkflowStatus).not.toHaveBeenCalled();
  });
});

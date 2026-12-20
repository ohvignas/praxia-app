import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadCaseBrief } from "../../../src/api/v1/praxia/agent/case-brief-live";
import type { PraxiaHandlerContext, PraxiaIdentity } from "../../../src/api/v1/praxia/context";
import type { CaseSummary } from "../../../src/api/v1/praxia/types";

const { listCaseDocuments } = vi.hoisted(() => ({
  listCaseDocuments: vi.fn().mockResolvedValue({ data: [{ name: "Contrat.pdf" }] }),
}));

vi.mock("../../../src/api/v1/praxia/cases/documents", () => ({
  listCaseDocuments,
}));

const IDENTITY: PraxiaIdentity = { userId: 42, cabinetId: "cab-1", isAdmin: false };
const CASE_ID = "00000000-aaaa-aaaa-aaaa-000000000001";

const SAMPLE: CaseSummary = {
  id: CASE_ID,
  client_id: "00000000-cccc-cccc-cccc-000000000001",
  reference: "AFF-2026-0001",
  client_name: "Dupont",
  matter: "Licenciement",
  sensitivity: "medium",
  jurisdiction_id: "FR",
  client_role: null,
  opposing_party: null,
  court: null,
  opposing_counsel: null,
  closed_at: null,
  closure_reason: null,
  retain_until: null,
  conflict_checked_at: null,
  conflict_hits: null,
  workflow_status: "active",
  created_at: "2026-05-19T10:00:00.000Z",
  pieces_count: 0,
};

function fakeCtx(getImpl: () => Promise<CaseSummary | null>, notes: unknown[] = []): PraxiaHandlerContext {
  return {
    notes: { list: vi.fn().mockReturnValue(notes) },
    cases: { get: vi.fn(getImpl) },
    tasks: { list: vi.fn().mockReturnValue([]) },
    deadlines: { list: vi.fn().mockReturnValue([]) },
    mail: { listThreadsByCase: vi.fn().mockReturnValue([]) },
  } as unknown as PraxiaHandlerContext;
}

describe("loadCaseBrief — isolation cabinet (IDOR)", () => {
  beforeEach(() => {
    listCaseDocuments.mockClear();
  });

  it("cases.get → null : not_found, listCaseDocuments jamais appelé", async () => {
    const ctx = fakeCtx(() => Promise.resolve(null));

    const result = await loadCaseBrief(ctx, IDENTITY, CASE_ID, "/tmp/praxia-brief");

    expect(result.empty).toBe(true);
    expect(result.reason).toBe("not_found");
    // eslint-disable-next-line @typescript-eslint/unbound-method -- spy vi.fn(), pas de `this`
    expect(ctx.cases.get).toHaveBeenCalledWith({ id: CASE_ID, cabinet_id: IDENTITY.cabinetId });
    expect(listCaseDocuments).not.toHaveBeenCalled();
  });

  it("cases.get → CaseSummary : fiche avec référence et objet", async () => {
    const ctx = fakeCtx(() => Promise.resolve(SAMPLE));

    const result = await loadCaseBrief(ctx, IDENTITY, CASE_ID, "/tmp/praxia-brief");

    expect(result.empty).toBe(false);
    expect(result.text).toContain("AFF-2026-0001");
    expect(result.text).toContain("Licenciement");
    expect(listCaseDocuments).toHaveBeenCalled();
  });

  it("notes d'entretien : listées pour le bon cabinet/affaire, 5 premières dans le brief", async () => {
    const notes = Array.from({ length: 6 }, (_, i) => ({
      id: `n${i}`,
      title: `Entretien ${i + 1}`,
      body: `Contenu ${i + 1}`,
      met_at: "2026-11-03",
    }));
    const ctx = fakeCtx(() => Promise.resolve(SAMPLE), notes);
    const result = await loadCaseBrief(ctx, IDENTITY, CASE_ID, "/tmp/praxia-brief");
    // eslint-disable-next-line @typescript-eslint/unbound-method -- spy vi.fn(), pas de `this`
    expect(ctx.notes?.list).toHaveBeenCalledWith({ cabinet_id: "cab-1", case_id: CASE_ID });
    expect(result.text).toContain("Entretien 1");
    expect(result.text).toContain("Contenu 5");
    expect(result.text).not.toContain("Entretien 6");
  });
});

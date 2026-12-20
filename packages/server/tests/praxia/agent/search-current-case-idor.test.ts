import { describe, it, expect, vi } from "vitest";
import { tmpdir } from "node:os";

import { liveAgentToolDeps } from "../../../src/api/v1/praxia/agent/deps-live";
import type { PraxiaHandlerContext, PraxiaIdentity } from "../../../src/api/v1/praxia/context";

const IDENTITY: PraxiaIdentity = { userId: 42, cabinetId: "cab-1", isAdmin: false };

describe("searchCurrentCasePieces — isolation cabinet (IDOR)", () => {
  it("dossier d'un autre cabinet → introuvable, AUCUNE lecture de l'index", async () => {
    const retrieve = vi.fn();
    const get = vi.fn().mockResolvedValue(null);
    const deps = liveAgentToolDeps({
      ctx: {
        cases: { get },
        caseDocumentEvidence: { retrieve },
      } as unknown as PraxiaHandlerContext,
      identity: IDENTITY,
      bearer: null,
      documentOptions: {
        dataDir: tmpdir(),
        documents: { import: vi.fn(() => Promise.resolve({ data: [] })) },
      },
    });

    const out = await deps.searchCurrentCasePieces({
      caseId: "00000000-ffff-ffff-ffff-000000000099",
      query: "montant",
    });

    expect(out).toEqual({
      count: 0,
      results: [],
      message: "Cette affaire est introuvable.",
    });
    expect(get).toHaveBeenCalledWith({
      id: "00000000-ffff-ffff-ffff-000000000099",
      cabinet_id: "cab-1",
    });
    expect(retrieve).not.toHaveBeenCalled();
  });
});

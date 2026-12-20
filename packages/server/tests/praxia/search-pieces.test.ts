import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { openCaseSearchIndex } from "../../src/api/v1/praxia/cases/case-search-index.js";
import type { PraxiaHandlerContext } from "../../src/api/v1/praxia/context.js";
import { handleSearchPieces, handleSearchPiecesRoute } from "../../src/api/v1/praxia/search/handlers.js";

const KEY = Buffer.alloc(32, 7);
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

const identity = { userId: 1, cabinetId: "cab-1", isAdmin: true };

function ctxWith(caseIds: string[], requireAuth = false): PraxiaHandlerContext {
  return {
    requireAuth,
    auth: { verifyBearer: () => Promise.resolve(null) },
    cases: {
      list: () =>
        Promise.resolve({
          data: caseIds.map((id, i) => ({ id, reference: `AFF-2026-000${i + 1}`, client_name: `Client ${i + 1}` })),
          next_cursor: null,
        }),
    },
  } as unknown as PraxiaHandlerContext;
}

function chunk(caseId: string, documentId: string, label: string, text: string, id = `${documentId}-1`) {
  return {
    id, caseId, documentId, sourceRootName: label, sourceRelativePath: label,
    pageStart: null, pageEnd: null, headingPath: [], text, tokenEstimate: 10, sha256: "a".repeat(64),
  };
}

async function setup() {
  const dataDir = await mkdtemp(join(tmpdir(), "praxia-search-pieces-"));
  dirs.push(dataDir);
  const index = await openCaseSearchIndex(dataDir, KEY);
  index.upsertChunks([
    chunk("case-1", "doc-1", "convocation-prudhommes.txt", "Le salarié est convoqué par la société Servient devant le conseil. Article L1235-3."),
    chunk("case-other", "doc-x", "secret.txt", "Servient confidentiel d'un autre cabinet."),
  ]);
  index.close();
  return dataDir;
}

describe("recherche dans les pièces", () => {
  it("trouve « Servient » dans le texte d'une pièce", async () => {
    const dataDir = await setup();
    const res = await handleSearchPieces("Servient", identity, ctxWith(["case-1"]), dataDir);
    expect(res.data[0]).toMatchObject({
      caseId: "case-1", documentId: "doc-1", sourceLabel: "convocation-prudhommes.txt", caseReference: "AFF-2026-0001",
    });
  });

  it("isolation par cabinet : une affaire d'un autre cabinet n'est jamais renvoyée", async () => {
    const dataDir = await setup();
    const res = await handleSearchPieces("Servient", identity, ctxWith(["case-1"]), dataDir);
    expect(res.data.map((h) => h.caseId)).toEqual(["case-1"]);
    expect((await handleSearchPieces("confidentiel", identity, ctxWith(["case-1"]), dataDir)).data).toEqual([]);
  });

  it.each(["L1235-3", "\"", "a", "  ", "AND OR NOT *", "\"\"\"unclosed", "NEAR("])("requête spéciale %j : jamais d'exception", async (q) => {
    const dataDir = await setup();
    await expect(handleSearchPieces(q, identity, ctxWith(["case-1"]), dataDir)).resolves.toHaveProperty("data");
  });

  it("moins de 3 caractères : aucune recherche", async () => {
    const dataDir = await setup();
    expect((await handleSearchPieces(" ab ", identity, ctxWith(["case-1"]), dataDir)).data).toEqual([]);
  });

  it("la route exige l'authentification", async () => {
    const dataDir = await setup();
    const out = await handleSearchPiecesRoute({ q: "Servient" }, null, ctxWith(["case-1"], true), { dataDir });
    expect(out).toMatchObject({ ok: false, status: 401 });
  });

  it("échec réel de l'index : 503 search_unavailable, pas une liste vide", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "praxia-search-fail-"));
    dirs.push(dataDir);
    const saved = process.env.PRAXIA_DB_KEY;
    delete process.env.PRAXIA_DB_KEY;
    try {
      const out = await handleSearchPiecesRoute({ q: "Servient" }, null, ctxWith(["case-1"]), { dataDir });
      expect(out).toMatchObject({ ok: false, status: 503, body: { error: { type: "search_unavailable" } } });
      const short = await handleSearchPiecesRoute({ q: "ab" }, null, ctxWith(["case-1"]), { dataDir });
      expect(short).toMatchObject({ ok: true, body: { data: [] } });
    } finally {
      process.env.PRAXIA_DB_KEY = saved;
    }
  });
});

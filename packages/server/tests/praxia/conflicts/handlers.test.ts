import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { openCaseSearchIndex } from "../../../src/api/v1/praxia/cases/case-search-index.js";
import { getIndex } from "../../../src/api/v1/praxia/search/handlers.js";
import { SqlCipherCaseStore } from "../../../src/persistence/case-store.js";
import { SCHEMA_SQL } from "../../../src/persistence/schema.js";
import Database from "better-sqlite3-multiple-ciphers";
import { handleCheckConflictsRoute } from "../../../src/api/v1/praxia/conflicts/handlers.js";
import type { ConflictHit } from "../../../src/api/v1/praxia/conflicts/types.js";
import { makePraxiaCtx, SAMPLE_CASE } from "../_fixtures.js";

const KEY = Buffer.alloc(32, 7);
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

function chunk(caseId: string, documentId: string, label: string, text: string) {
  return {
    id: `${documentId}-1`, caseId, documentId, sourceRootName: label, sourceRelativePath: label,
    pageStart: null, pageEnd: null, headingPath: [], text, tokenEstimate: 10, sha256: "a".repeat(64),
  };
}

async function setup() {
  const dataDir = await mkdtemp(join(tmpdir(), "praxia-conflicts-"));
  dirs.push(dataDir);
  const index = await openCaseSearchIndex(dataDir, KEY);
  index.upsertChunks([
    chunk("case-3", "doc-3", "assignation.txt", "L'assignation est délivrée à la demande de Marc Durand, demeurant à Lyon."),
    chunk("case-other", "doc-x", "autre.txt", "Marc Durand figure aussi dans le dossier d'un autre cabinet."),
  ]);
  index.close();
  return dataDir;
}

function ctxWith(cases: Array<Record<string, unknown>>, clients: Array<{ id: string; name: string }> = []) {
  const ctx = makePraxiaCtx();
  ctx.cases.list.mockResolvedValue({
    data: cases.map((c) => ({ ...SAMPLE_CASE, ...c })),
    next_cursor: null,
  });
  ctx.clients.list.mockReturnValue(clients.map((c) => ({ ...c, cabinet_id: "cab-1", contact: null, created_at: "2026-01-01" })));
  return ctx;
}

async function check(ctx: ReturnType<typeof ctxWith>, dataDir: string, name: string, role: string, clientId?: string): Promise<ConflictHit[]> {
  const res = await handleCheckConflictsRoute({ name, role, ...(clientId ? { clientId } : {}) }, "valid-token", ctx, { dataDir });
  if (!res.ok) throw new Error(`attendu 200, reçu ${res.status}`);
  return res.body.data;
}

describe("contrôle des conflits d'intérêts", () => {
  it("client « Marc Durand » alors qu'une affaire a pour partie adverse « M. Marc DURAND »", async () => {
    const dataDir = await setup();
    const ctx = ctxWith([{ id: "case-3", reference: "AFF-2026-0003", opposing_party: "M. Marc DURAND" }]);
    const hits = await check(ctx, dataDir, "Marc Durand", "client");
    expect(hits).toContainEqual({
      kind: "partie_adverse", label: "M. Marc DURAND", caseId: "case-3", caseReference: "AFF-2026-0003",
    });
  });

  it("client trouvé comme avocat adverse d'une autre affaire", async () => {
    const dataDir = await setup();
    const ctx = ctxWith([{ id: "case-5", reference: "AFF-2026-0005", opposing_counsel: "Me Camille Martin" }]);
    const hits = await check(ctx, dataDir, "Camille MARTIN", "client");
    expect(hits).toEqual([
      { kind: "avocat_adverse", label: "Me Camille Martin", caseId: "case-5", caseReference: "AFF-2026-0005" },
    ]);
  });

  it("client cité dans le texte d'une pièce (phrase exacte), jamais dans une affaire d'un autre cabinet", async () => {
    const dataDir = await setup();
    const ctx = ctxWith([{ id: "case-3", reference: "AFF-2026-0003" }]);
    const hits = await check(ctx, dataDir, "Marc Durand", "client");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ kind: "piece", caseId: "case-3", caseReference: "AFF-2026-0003", label: "assignation.txt" });
    // « Durand Marc » (ordre inversé) n'est pas la phrase exacte : pas de touche pièce.
    expect(await check(ctx, dataDir, "Durand Marc", "client")).toEqual([]);
  });

  it("partie adverse saisie : cherchée parmi les clients du cabinet", async () => {
    const dataDir = await setup();
    const ctx = ctxWith([], [{ id: "cli-1", name: "Durand, Marc" }, { id: "cli-2", name: "SAS Méridien" }]);
    const hits = await check(ctx, dataDir, "Marc Durand", "adverse");
    expect(hits).toEqual([{ kind: "client", label: "Durand, Marc", caseId: null, caseReference: null, clientId: "cli-1" }]);
  });

  it("deux clients homonymes : deux touches, chacune avec l'identifiant de son client", async () => {
    const dataDir = await setup();
    const ctx = ctxWith([], [{ id: "cli-1", name: "Durand, Marc" }, { id: "cli-7", name: "Durand, Marc" }]);
    const hits = await check(ctx, dataDir, "Marc Durand", "adverse");
    expect(hits.map((h) => (h as { clientId?: string }).clientId)).toEqual(["cli-1", "cli-7"]);
  });

  it("aucun rapprochement : liste vide ; un mot court seul ne déclenche rien", async () => {
    const dataDir = await setup();
    const ctx = ctxWith([{ id: "case-3", reference: "AFF-2026-0003", opposing_party: "Le Mans Auto" }]);
    expect(await check(ctx, dataDir, "Isabelle Roche", "client")).toEqual([]);
    expect(await check(ctx, dataDir, "Le", "client")).toEqual([]);
  });

  it("20 touches au plus", async () => {
    const dataDir = await setup();
    const cases = Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, reference: `R${i}`, opposing_party: "Marc Durand" }));
    expect(await check(ctxWith(cases), dataDir, "Marc Durand", "client")).toHaveLength(20);
  });

  it("paramètres invalides → 400 ; sans jeton → 401", async () => {
    const dataDir = await setup();
    const ctx = ctxWith([]);
    const bad = await handleCheckConflictsRoute({ name: "x", role: "autre" }, "valid-token", ctx, { dataDir });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.status).toBe(400);
    const anon = await handleCheckConflictsRoute({ name: "Marc", role: "client" }, "mauvais", ctx, { dataDir });
    expect(anon.ok).toBe(false);
    if (!anon.ok) expect(anon.status).toBe(401);
  });

  it("client récurrent : les affaires du même client ne sont jamais des conflits", async () => {
    const dataDir = await setup();
    const ctx = ctxWith([
      { id: "case-3", reference: "AFF-2026-0003", client_id: "cli-9", opposing_party: "Marc Durand" },
    ]);
    expect(await check(ctx, dataDir, "Marc Durand", "client", "cli-9")).toEqual([]);
    // Un autre client reste concerné.
    expect((await check(ctx, dataDir, "Marc Durand", "client", "cli-autre")).length).toBeGreaterThan(0);
  });

  it("au-delà de 200 affaires : toutes sont contrôlées", async () => {
    const dataDir = await setup();
    const db = new Database(":memory:");
    db.exec(SCHEMA_SQL);
    db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1','T',0,'2026-01-01')").run();
    const ins = db.prepare(
      "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, opposing_party, created_by_id, is_seed, created_at) VALUES (?, 'cab-1', ?, 'C', 'M', 'medium', ?, 1, 0, ?)",
    );
    // La plus ancienne affaire (hors des 200 plus récentes) porte la partie adverse.
    ins.run("old", "AFF-OLD", "Marc Durand", "2020-01-01T00:00:00.000Z");
    for (let i = 0; i < 250; i++) ins.run(`n${i}`, `AFF-${i}`, null, `2026-01-01T00:00:${String(i % 60).padStart(2, "0")}.${String(i).padStart(3, "0")}Z`);
    const ctx = ctxWith([]);
    ctx.cases = new SqlCipherCaseStore(db) as unknown as typeof ctx.cases;
    const hits = await check(ctx, dataDir, "Marc Durand", "client");
    expect(hits).toContainEqual(expect.objectContaining({ kind: "partie_adverse", caseReference: "AFF-OLD" }));
  });

  it("erreur d'exécution de l'index : 503, jamais un faux « aucun conflit »", async () => {
    const dataDir = await setup();
    (await getIndex(dataDir)).close();
    const ctx = ctxWith([{ id: "case-3", reference: "AFF-2026-0003" }]);
    const res = await handleCheckConflictsRoute({ name: "Marc Durand", role: "client" }, "valid-token", ctx, { dataDir });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(503);
  });

  it("journal d'audit : nombre de correspondances, jamais le nom saisi", async () => {
    const dataDir = await setup();
    const ctx = ctxWith([{ id: "case-3", reference: "AFF-2026-0003", opposing_party: "Marc Durand" }]);
    await check(ctx, dataDir, "Marc Durand", "client");
    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    const entry = ctx.audit.log.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(entry).toMatchObject({ action_type: "rag_query", status: "success", routing_decision: "local" });
    expect(JSON.stringify(entry)).not.toContain("Durand");
  });
});

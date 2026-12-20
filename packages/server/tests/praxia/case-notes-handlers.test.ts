import { beforeEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";

import {
  handleCreateCaseNote,
  handleDeleteCaseNote,
  handleListCaseNotes,
  handleUpdateCaseNote,
} from "../../src/api/v1/praxia/case-notes/handlers.js";
import { SqlCipherCaseNoteStore } from "../../src/persistence/case-note-store.js";
import { resetMonotonicClock } from "../../src/persistence/monotonic-clock.js";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

const OTHER_CASE = "00000000-dddd-dddd-dddd-000000000009";
const SECOND_CASE = "00000000-dddd-dddd-dddd-000000000002";

function setup() {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1','T',0,'2026-01-01')").run();
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-2','U',0,'2026-01-01')").run();
  const addCase = (id: string, cab: string, ref: string) =>
    db.prepare(
      "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES (?,?,?,'C','M','medium',1,0,'2026-01-01')",
    ).run(id, cab, ref);
  addCase(SAMPLE_CASE.id, "cab-1", SAMPLE_CASE.reference);
  addCase(SECOND_CASE, "cab-1", "AFF-SECONDE");
  addCase(OTHER_CASE, "cab-2", "AFF-AUTRE");
  const ctx = makePraxiaCtx();
  const store = new SqlCipherCaseNoteStore(db);
  (ctx as { notes: unknown }).notes = store;
  // Vrai contrôle d'existence : la table case_file, filtrée par cabinet.
  const find = db.prepare("SELECT id, reference FROM case_file WHERE id = ? AND cabinet_id = ?");
  ctx.cases.get = vi.fn((args: { id: string; cabinet_id: string }) => {
    const row: unknown = find.get(args.id, args.cabinet_id) ?? null;
    return Promise.resolve(row);
  }) as typeof ctx.cases.get;
  return { ctx, store };
}

const expectStatus = (r: { ok: boolean; status?: number }, status: number) => {
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.status).toBe(status);
};

describe("notes d'entretien", () => {
  beforeEach(() => {
    resetMonotonicClock();
  });

  it("affaire existante dans un autre cabinet → 404 sur les 4 routes, rien n'est modifié", async () => {
    const { ctx, store } = setup();
    const foreign = store.create({ cabinet_id: "cab-2", case_id: OTHER_CASE, title: "Secret", body: "contenu" });
    expectStatus(await handleListCaseNotes(OTHER_CASE, "valid-token", ctx), 404);
    expectStatus(await handleCreateCaseNote(OTHER_CASE, { title: "X" }, "valid-token", ctx), 404);
    expectStatus(await handleUpdateCaseNote(OTHER_CASE, foreign.id, { body: "écrasé" }, "valid-token", ctx), 404);
    expectStatus(await handleDeleteCaseNote(OTHER_CASE, foreign.id, "valid-token", ctx), 404);
    const left = store.list({ cabinet_id: "cab-2", case_id: OTHER_CASE });
    expect(left).toHaveLength(1);
    expect(left[0]?.body).toBe("contenu");
    expect(ctx.cases.get).toHaveBeenCalledWith({ id: OTHER_CASE, cabinet_id: "cab-1" });
  });

  it("affaire inconnue → 404 ; identifiant invalide → 400 ; sans jeton → 401", async () => {
    const { ctx } = setup();
    const ghost = "00000000-dddd-dddd-dddd-0000000000aa";
    expectStatus(await handleListCaseNotes(ghost, "valid-token", ctx), 404);
    expectStatus(await handleCreateCaseNote(ghost, { title: "X" }, "valid-token", ctx), 404);
    expectStatus(await handleUpdateCaseNote(ghost, "note-000000001", { title: "X" }, "valid-token", ctx), 404);
    expectStatus(await handleDeleteCaseNote(ghost, "note-000000001", "valid-token", ctx), 404);
    expectStatus(await handleListCaseNotes("../x", "valid-token", ctx), 400);
    expectStatus(await handleUpdateCaseNote(SAMPLE_CASE.id, "../x", { title: "X" }, "valid-token", ctx), 400);
    expectStatus(await handleDeleteCaseNote(SAMPLE_CASE.id, "../x", "valid-token", ctx), 400);
    expectStatus(await handleListCaseNotes(SAMPLE_CASE.id, null, ctx), 401);
  });

  it("note d'une autre affaire ou d'un autre cabinet via PATCH/DELETE → 404, rien n'est modifié", async () => {
    const { ctx, store } = setup();
    const other = store.create({ cabinet_id: "cab-1", case_id: SECOND_CASE, title: "Autre affaire", body: "a" });
    const foreign = store.create({ cabinet_id: "cab-2", case_id: OTHER_CASE, title: "Autre cabinet", body: "b" });
    for (const n of [other, foreign]) {
      expectStatus(await handleUpdateCaseNote(SAMPLE_CASE.id, n.id, { body: "écrasé" }, "valid-token", ctx), 404);
      expectStatus(await handleDeleteCaseNote(SAMPLE_CASE.id, n.id, "valid-token", ctx), 404);
    }
    expect(store.list({ cabinet_id: "cab-1", case_id: SECOND_CASE })[0]?.body).toBe("a");
    expect(store.list({ cabinet_id: "cab-2", case_id: OTHER_CASE })[0]?.body).toBe("b");
  });

  it("CRUD : crée (201), liste triée, modifie, supprime ; audit sans le contenu", async () => {
    const { ctx } = setup();
    const a = await handleCreateCaseNote(
      SAMPLE_CASE.id, { title: "RDV du 3 novembre", body: "Le client raconte le licenciement.", met_at: "2026-11-03" }, "valid-token", ctx,
    );
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.status).toBe(201);
    const b = await handleCreateCaseNote(SAMPLE_CASE.id, { title: "Appel" }, "valid-token", ctx);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    expect(b.body).toMatchObject({ body: "", met_at: null });

    const list = await handleListCaseNotes(SAMPLE_CASE.id, "valid-token", ctx);
    expect(list.ok && list.body.data.map((n) => n.title)).toEqual(["RDV du 3 novembre", "Appel"]);

    const upd = await handleUpdateCaseNote(SAMPLE_CASE.id, a.body.id, { body: "Nouveau texte", met_at: null }, "valid-token", ctx);
    expect(upd.ok && upd.body).toMatchObject({ title: "RDV du 3 novembre", body: "Nouveau texte", met_at: null });

    const del = await handleDeleteCaseNote(SAMPLE_CASE.id, a.body.id, "valid-token", ctx);
    expect(del.ok && del.body).toEqual({ deleted: true });
    expectStatus(await handleDeleteCaseNote(SAMPLE_CASE.id, a.body.id, "valid-token", ctx), 404);

    const calls = ctx.audit.log.mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(calls.length).toBe(4);
    expect(calls.every((c) => c.action_type === "config_change" && c.case_file_id === SAMPLE_CASE.id)).toBe(true);
    expect(JSON.stringify(calls)).not.toContain("licenciement");
    expect(JSON.stringify(calls)).not.toContain("Nouveau texte");
  });

  it("validation zod : titre vide/blanc ou > 200, corps > 50 000, date impossible/mal formée, PATCH vide → 400", async () => {
    const { ctx, store } = setup();
    const bad = [
      { title: "" },
      { title: "   " },
      { title: "x".repeat(201) },
      { title: "T", body: "x".repeat(50_001) },
      { title: "T", met_at: "2026-02-30" },
      { title: "T", met_at: "03/11/2026" },
      {},
    ];
    for (const body of bad) expectStatus(await handleCreateCaseNote(SAMPLE_CASE.id, body, "valid-token", ctx), 400);
    expect((await handleCreateCaseNote(SAMPLE_CASE.id, { title: "x".repeat(200), body: "y".repeat(50_000) }, "valid-token", ctx)).ok).toBe(true);
    const n = store.create({ cabinet_id: "cab-1", case_id: SAMPLE_CASE.id, title: "T" });
    for (const body of [{}, { title: "" }, { body: "x".repeat(50_001) }, { met_at: "2026-13-01" }]) {
      expectStatus(await handleUpdateCaseNote(SAMPLE_CASE.id, n.id, body, "valid-token", ctx), 400);
    }
    expectStatus(await handleUpdateCaseNote(SAMPLE_CASE.id, "note-000000001", { title: "Nouveau" }, "valid-token", ctx), 404);
  });

  it("store absent → 500", async () => {
    const { ctx } = setup();
    (ctx as { notes: unknown }).notes = null;
    expectStatus(await handleListCaseNotes(SAMPLE_CASE.id, "valid-token", ctx), 500);
  });
});

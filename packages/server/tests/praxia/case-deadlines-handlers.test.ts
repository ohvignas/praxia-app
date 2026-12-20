import { describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";

import {
  handleCreateDeadline,
  handleDeleteDeadline,
  handleListDeadlines,
  handleListDeadlinesRange,
  handleListOverdueDeadlines,
  handleUpdateDeadline,
} from "../../src/api/v1/praxia/case-deadlines/handlers.js";
import { SqlCipherDeadlineStore } from "../../src/persistence/case-deadline-store.js";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

const OTHER_CASE = "00000000-dddd-dddd-dddd-000000000009";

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
  addCase(OTHER_CASE, "cab-2", "AFF-AUTRE");
  const ctx = makePraxiaCtx();
  const store = new SqlCipherDeadlineStore(db);
  (ctx as { deadlines: unknown }).deadlines = store;
  // Vrai contrôle d'existence : la table case_file, filtrée par cabinet (le faux de _fixtures l'ignore).
  const find = db.prepare("SELECT id, reference FROM case_file WHERE id = ? AND cabinet_id = ?");
  ctx.cases.get = vi.fn((args: { id: string; cabinet_id: string }) => {
    const row: unknown = find.get(args.id, args.cabinet_id) ?? null;
    return Promise.resolve(row);
  }) as typeof ctx.cases.get;
  return { ctx, store, db };
}

describe("échéances d'affaire", () => {
  const expect404 = (r: { ok: boolean; status?: number }) => {
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(404);
  };

  it("affaire existante mais d'un autre cabinet → 404 (liste, création, modification, suppression)", async () => {
    const { ctx, store } = setup();
    const foreign = store.create({ cabinet_id: "cab-2", case_id: OTHER_CASE, label: "Secret", due_date: "2026-12-01" });
    expect404(await handleListDeadlines(OTHER_CASE, "valid-token", ctx));
    expect404(await handleCreateDeadline(OTHER_CASE, { label: "X", due_date: "2026-12-01" }, "valid-token", ctx));
    expect404(await handleUpdateDeadline(OTHER_CASE, foreign.id, { done: true }, "valid-token", ctx));
    expect404(await handleDeleteDeadline(OTHER_CASE, foreign.id, "valid-token", ctx));
    expect(store.list({ cabinet_id: "cab-2", case_id: OTHER_CASE })).toHaveLength(1);
    expect(store.list({ cabinet_id: "cab-2", case_id: OTHER_CASE })[0]?.done_at).toBeNull();
    // Le contrôle interroge bien l'affaire DU cabinet de l'appelant.
    expect(ctx.cases.get).toHaveBeenCalledWith({ id: OTHER_CASE, cabinet_id: "cab-1" });
  });

  it("affaire inconnue → 404 (liste, création, modification, suppression)", async () => {
    const { ctx } = setup();
    const ghost = "00000000-dddd-dddd-dddd-0000000000aa";
    expect404(await handleListDeadlines(ghost, "valid-token", ctx));
    expect404(await handleCreateDeadline(ghost, { label: "X", due_date: "2026-12-01" }, "valid-token", ctx));
    expect404(await handleUpdateDeadline(ghost, "deadline-000001", { done: true }, "valid-token", ctx));
    expect404(await handleDeleteDeadline(ghost, "deadline-000001", "valid-token", ctx));
  });

  it("PATCH/DELETE : échéance de cab-1 rattachée à une affaire absente ou d'un autre cabinet → 404, rien n'est modifié", async () => {
    const { ctx, store } = setup();
    const ghost = "00000000-dddd-dddd-dddd-0000000000aa";
    // Le store seul l'accepterait (cabinet_id + case_id concordent) : seul le contrôle d'affaire peut refuser.
    const orphan = store.create({ cabinet_id: "cab-1", case_id: ghost, label: "Orpheline", due_date: "2026-12-01" });
    const crossed = store.create({ cabinet_id: "cab-1", case_id: OTHER_CASE, label: "Croisée", due_date: "2026-12-02" });
    for (const d of [orphan, crossed]) {
      expect404(await handleUpdateDeadline(d.case_id, d.id, { done: true }, "valid-token", ctx));
      expect404(await handleDeleteDeadline(d.case_id, d.id, "valid-token", ctx));
    }
    expect(store.list({ cabinet_id: "cab-1", case_id: ghost })[0]?.done_at).toBeNull();
    expect(store.list({ cabinet_id: "cab-1", case_id: OTHER_CASE })).toHaveLength(1);
  });

  it("création avec type, puis PATCH done:true remplit done_at, done:false le remet à null ; audit avec case_file_id", async () => {
    const { ctx } = setup();
    const created = await handleCreateDeadline(
      SAMPLE_CASE.id, { label: "Audience de plaidoirie", due_date: "2026-12-01", kind: "audience" }, "valid-token", ctx,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.body).toMatchObject({ kind: "audience", done_at: null });

    const done = await handleUpdateDeadline(SAMPLE_CASE.id, created.body.id, { done: true }, "valid-token", ctx);
    expect(done.ok).toBe(true);
    if (done.ok) expect(done.body.done_at).toBeTruthy();

    const undone = await handleUpdateDeadline(SAMPLE_CASE.id, created.body.id, { done: false }, "valid-token", ctx);
    expect(undone.ok).toBe(true);
    if (undone.ok) expect(undone.body.done_at).toBeNull();

    const calls = ctx.audit.log.mock.calls.map((c) => c[0] as { action_type: string; case_file_id?: string });
    expect(calls.length).toBe(3);
    expect(calls.every((c) => c.action_type === "config_change" && c.case_file_id === SAMPLE_CASE.id)).toBe(true);
  });

  it("PATCH : corps vide, type inconnu, date impossible → 400 ; échéance inconnue → 404", async () => {
    const { ctx } = setup();
    for (const body of [{}, { kind: "autre" }, { due_date: "2026-13-45" }]) {
      const r = await handleUpdateDeadline(SAMPLE_CASE.id, "deadline-000001", body, "valid-token", ctx);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.status).toBe(400);
    }
    const r = await handleUpdateDeadline(SAMPLE_CASE.id, "deadline-000001", { label: "Nouveau" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(404);
  });

  it("création : date réelle exigée (2026-02-30 → 400)", async () => {
    const { ctx } = setup();
    const r = await handleCreateDeadline(SAMPLE_CASE.id, { label: "X", due_date: "2026-02-30" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });
});

describe("GET /v1/deadlines (agenda)", () => {
  it("renvoie les échéances du cabinet dans la plage, avec référence d'affaire ; exclut l'autre cabinet", async () => {
    const { ctx, store } = setup();
    store.create({ cabinet_id: "cab-1", case_id: SAMPLE_CASE.id, label: "Mienne", due_date: "2026-11-20" });
    store.create({ cabinet_id: "cab-2", case_id: OTHER_CASE, label: "Autre", due_date: "2026-11-20" });
    const r = await handleListDeadlinesRange({ from: "2026-11-14", to: "2026-12-14" }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body.data).toHaveLength(1);
    expect(r.body.data[0]).toMatchObject({ label: "Mienne", case_reference: SAMPLE_CASE.reference, client_name: "C" });
  });

  it("dates invalides, from > to, plage > 366 jours, paramètres manquants → 400 ; 366 jours accepté", async () => {
    const { ctx } = setup();
    const bad = [
      { from: "2026-13-45", to: "2026-12-01" },
      { from: "2026-12-02", to: "2026-12-01" },
      { from: "2026-01-01", to: "2027-01-03" },
      { from: "2026-01-01" },
      {},
    ];
    for (const q of bad) {
      const r = await handleListDeadlinesRange(q, "valid-token", ctx);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.status).toBe(400);
    }
    const ok = await handleListDeadlinesRange({ from: "2026-01-01", to: "2027-01-02" }, "valid-token", ctx);
    expect(ok.ok).toBe(true);
  });

  it("sans jeton → 401 ; base non montée → 500", async () => {
    const { ctx } = setup();
    const anon = await handleListDeadlinesRange({ from: "2026-11-14", to: "2026-11-20" }, null, ctx);
    expect(anon.ok).toBe(false);
    if (!anon.ok) expect(anon.status).toBe(401);
    (ctx as { deadlines: unknown }).deadlines = null;
    const none = await handleListDeadlinesRange({ from: "2026-11-14", to: "2026-11-20" }, "valid-token", ctx);
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.status).toBe(500);
  });
});

describe("GET /v1/deadlines/overdue (agenda : en retard)", () => {
  it("renvoie les échéances non faites avant la date, du seul cabinet appelant", async () => {
    const { ctx, store } = setup();
    store.create({ cabinet_id: "cab-1", case_id: SAMPLE_CASE.id, label: "Oubliée", due_date: "2024-03-01" });
    store.create({ cabinet_id: "cab-1", case_id: SAMPLE_CASE.id, label: "À venir", due_date: "2026-11-20" });
    store.create({ cabinet_id: "cab-2", case_id: OTHER_CASE, label: "Autre", due_date: "2026-11-01" });
    const r = await handleListOverdueDeadlines({ before: "2026-11-14" }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body.data.map((d) => d.label)).toEqual(["Oubliée"]);
    expect(r.body.data[0]).toMatchObject({ case_reference: SAMPLE_CASE.reference });
    // Clôture de l'affaire transmise au poste (« affaire clôturée ») : null pour une affaire ouverte.
    expect(r.body.data[0]?.case_closed_at).toBeNull();
  });

  it("date absente ou invalide → 400 ; sans jeton → 401 ; base non montée → 500", async () => {
    const { ctx } = setup();
    for (const q of [{}, { before: "2026-02-30" }, { before: "demain" }]) {
      const r = await handleListOverdueDeadlines(q, "valid-token", ctx);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.status).toBe(400);
    }
    const anon = await handleListOverdueDeadlines({ before: "2026-11-14" }, null, ctx);
    expect(anon.ok).toBe(false);
    if (!anon.ok) expect(anon.status).toBe(401);
    (ctx as { deadlines: unknown }).deadlines = null;
    const none = await handleListOverdueDeadlines({ before: "2026-11-14" }, "valid-token", ctx);
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.status).toBe(500);
  });
});

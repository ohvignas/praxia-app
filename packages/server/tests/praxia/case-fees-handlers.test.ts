import { describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";

import {
  handleCreateTimeEntry,
  handleDeleteTimeEntry,
  handleGetFeeAgreement,
  handleListTimeEntries,
  handlePutFeeAgreement,
} from "../../src/api/v1/praxia/case-fees/handlers.js";
import { SqlCipherTimeEntryStore } from "../../src/persistence/time-entry-store.js";
import { SqlCipherFeeAgreementStore } from "../../src/persistence/fee-agreement-store.js";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

const OTHER_CASE = "00000000-dddd-dddd-dddd-000000000009";
const SECOND_CASE = "00000000-dddd-dddd-dddd-000000000002";
const TOKEN = "valid-token";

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
  const timeEntries = new SqlCipherTimeEntryStore(db);
  const feeAgreements = new SqlCipherFeeAgreementStore(db);
  (ctx as { timeEntries: unknown }).timeEntries = timeEntries;
  (ctx as { feeAgreements: unknown }).feeAgreements = feeAgreements;
  // Vrai contrôle d'existence : la table case_file, filtrée par cabinet.
  const find = db.prepare("SELECT id, reference FROM case_file WHERE id = ? AND cabinet_id = ?");
  ctx.cases.get = vi.fn((args: { id: string; cabinet_id: string }) => {
    const row: unknown = find.get(args.id, args.cabinet_id) ?? null;
    return Promise.resolve(row);
  }) as typeof ctx.cases.get;
  return { ctx, timeEntries, feeAgreements };
}

const expectStatus = (r: { ok: boolean; status?: number }, status: number) => {
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.status).toBe(status);
};

const entry = (over: Record<string, unknown> = {}) => ({ work_date: "2026-11-10", minutes: 30, description: "Appel", billable: true, ...over });

describe("saisies de temps", () => {
  it("affaire d'un autre cabinet → 404 sur les routes, rien n'est modifié", async () => {
    const { ctx, timeEntries } = setup();
    const foreign = timeEntries.create({ cabinet_id: "cab-2", case_id: OTHER_CASE, ...entry({ description: "Secret" }) });
    expectStatus(await handleListTimeEntries(OTHER_CASE, TOKEN, ctx), 404);
    expectStatus(await handleCreateTimeEntry(OTHER_CASE, entry(), TOKEN, ctx), 404);
    expectStatus(await handleDeleteTimeEntry(OTHER_CASE, foreign.id, TOKEN, ctx), 404);
    expect(timeEntries.list({ cabinet_id: "cab-2", case_id: OTHER_CASE })).toHaveLength(1);
    expect(ctx.cases.get).toHaveBeenCalledWith({ id: OTHER_CASE, cabinet_id: "cab-1" });
  });

  it("DELETE d'une saisie d'une autre affaire ou d'un autre cabinet → 404, rien n'est supprimé", async () => {
    const { ctx, timeEntries } = setup();
    const other = timeEntries.create({ cabinet_id: "cab-1", case_id: SECOND_CASE, ...entry() });
    const foreign = timeEntries.create({ cabinet_id: "cab-2", case_id: OTHER_CASE, ...entry() });
    for (const e of [other, foreign]) expectStatus(await handleDeleteTimeEntry(SAMPLE_CASE.id, e.id, TOKEN, ctx), 404);
    expect(timeEntries.list({ cabinet_id: "cab-1", case_id: SECOND_CASE })).toHaveLength(1);
    expect(timeEntries.list({ cabinet_id: "cab-2", case_id: OTHER_CASE })).toHaveLength(1);
  });

  it("affaire inconnue → 404 ; identifiant invalide → 400 ; sans jeton → 401", async () => {
    const { ctx } = setup();
    const ghost = "00000000-dddd-dddd-dddd-0000000000aa";
    expectStatus(await handleListTimeEntries(ghost, TOKEN, ctx), 404);
    expectStatus(await handleCreateTimeEntry(ghost, entry(), TOKEN, ctx), 404);
    expectStatus(await handleDeleteTimeEntry(ghost, "entry-000000001", TOKEN, ctx), 404);
    expectStatus(await handleListTimeEntries("../x", TOKEN, ctx), 400);
    expectStatus(await handleDeleteTimeEntry(SAMPLE_CASE.id, "../x", TOKEN, ctx), 400);
    expectStatus(await handleListTimeEntries(SAMPLE_CASE.id, null, ctx), 401);
  });

  it("validation : minutes 0 ou 1441 → 400, date impossible → 400, description > 500 → 400 ; bornes 1 et 1440 acceptées", async () => {
    const { ctx, timeEntries } = setup();
    const bad = [
      entry({ minutes: 0 }),
      entry({ minutes: 1441 }),
      entry({ minutes: 1.5 }),
      entry({ minutes: "30" }),
      entry({ work_date: "2026-02-30" }),
      entry({ work_date: "10/11/2026" }),
      entry({ description: "x".repeat(501) }),
      entry({ billable: "oui" }),
      {},
    ];
    for (const body of bad) expectStatus(await handleCreateTimeEntry(SAMPLE_CASE.id, body, TOKEN, ctx), 400);
    expect(timeEntries.list({ cabinet_id: "cab-1", case_id: SAMPLE_CASE.id })).toHaveLength(0);
    expect((await handleCreateTimeEntry(SAMPLE_CASE.id, entry({ minutes: 1 }), TOKEN, ctx)).ok).toBe(true);
    expect((await handleCreateTimeEntry(SAMPLE_CASE.id, entry({ minutes: 1440 }), TOKEN, ctx)).ok).toBe(true);
  });

  it("CRUD : crée (201, facturable par défaut), liste les 3 saisies (30+45+15 = 90 min), supprime ; audit sans description", async () => {
    const { ctx } = setup();
    const a = await handleCreateTimeEntry(SAMPLE_CASE.id, entry({ minutes: 30, description: "Étude du dossier Dupont" }), TOKEN, ctx);
    expect(a.ok && a.status).toBe(201);
    const b = await handleCreateTimeEntry(SAMPLE_CASE.id, { work_date: "2026-11-11", minutes: 45 }, TOKEN, ctx);
    expect(b.ok && b.body).toMatchObject({ billable: true, description: "" });
    await handleCreateTimeEntry(SAMPLE_CASE.id, entry({ minutes: 15, billable: false }), TOKEN, ctx);

    const list = await handleListTimeEntries(SAMPLE_CASE.id, TOKEN, ctx);
    expect(list.ok && list.body.data.reduce((s, e) => s + e.minutes, 0)).toBe(90);
    if (!a.ok) return;
    const del = await handleDeleteTimeEntry(SAMPLE_CASE.id, a.body.id, TOKEN, ctx);
    expect(del.ok && del.body).toEqual({ deleted: true });
    expectStatus(await handleDeleteTimeEntry(SAMPLE_CASE.id, a.body.id, TOKEN, ctx), 404);

    const calls = ctx.audit.log.mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(calls).toHaveLength(4);
    expect(calls.every((c) => c.action_type === "config_change" && c.case_file_id === SAMPLE_CASE.id)).toBe(true);
    expect(JSON.stringify(calls)).not.toContain("Dupont");
  });

  it("store absent → 500", async () => {
    const { ctx } = setup();
    (ctx as { timeEntries: unknown }).timeEntries = null;
    expectStatus(await handleListTimeEntries(SAMPLE_CASE.id, TOKEN, ctx), 500);
  });
});

describe("convention d'honoraires", () => {
  it("GET sans convention → data null ; PUT crée puis remplace ; GET relit ; audit sans montants ni notes", async () => {
    const { ctx } = setup();
    const empty = await handleGetFeeAgreement(SAMPLE_CASE.id, TOKEN, ctx);
    expect(empty.ok && empty.body).toEqual({ data: null });
    const put = await handlePutFeeAgreement(
      SAMPLE_CASE.id, { mode: "horaire", hourly_rate_cents: 15000, vat_rate_pct: 20, signed_at: "2026-11-01", notes: "Honoraires confidentiels 777" }, TOKEN, ctx,
    );
    expect(put.ok && put.status).toBe(200);
    const again = await handlePutFeeAgreement(SAMPLE_CASE.id, { mode: "horaire", hourly_rate_cents: 18000 }, TOKEN, ctx);
    expect(again.ok && again.body).toMatchObject({ hourly_rate_cents: 18000, vat_rate_pct: null, notes: null });
    const got = await handleGetFeeAgreement(SAMPLE_CASE.id, TOKEN, ctx);
    expect(got.ok && got.body.data).toMatchObject({ mode: "horaire", hourly_rate_cents: 18000 });
    const calls = ctx.audit.log.mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.action_type === "config_change" && c.case_file_id === SAMPLE_CASE.id)).toBe(true);
    expect(JSON.stringify(calls)).not.toMatch(/15000|18000|777/);
  });

  it("les champs non pertinents pour le mode restent null", async () => {
    const { ctx } = setup();
    const all = { hourly_rate_cents: 15000, flat_fee_cents: 50000, success_fee_pct: 10, vat_rate_pct: 20 };
    const horaire = await handlePutFeeAgreement(SAMPLE_CASE.id, { mode: "horaire", ...all }, TOKEN, ctx);
    expect(horaire.ok && horaire.body).toMatchObject({ hourly_rate_cents: 15000, flat_fee_cents: null, success_fee_pct: null, vat_rate_pct: 20 });
    const forfait = await handlePutFeeAgreement(SAMPLE_CASE.id, { mode: "forfait", ...all }, TOKEN, ctx);
    expect(forfait.ok && forfait.body).toMatchObject({ hourly_rate_cents: null, flat_fee_cents: 50000, success_fee_pct: null });
    const resultat = await handlePutFeeAgreement(SAMPLE_CASE.id, { mode: "resultat", ...all }, TOKEN, ctx);
    expect(resultat.ok && resultat.body).toMatchObject({ hourly_rate_cents: null, flat_fee_cents: null, success_fee_pct: 10 });
    const mixte = await handlePutFeeAgreement(SAMPLE_CASE.id, { mode: "mixte", ...all }, TOKEN, ctx);
    expect(mixte.ok && mixte.body).toMatchObject({ hourly_rate_cents: 15000, flat_fee_cents: 50000, success_fee_pct: 10 });
  });

  it("validation : mode inconnu, montants négatifs / décimaux / > 100 000 000, pourcentages hors 0..100, date impossible → 400", async () => {
    const { ctx, feeAgreements } = setup();
    const bad = [
      {},
      { mode: "gratuit" },
      { mode: "horaire", hourly_rate_cents: -1 },
      { mode: "horaire", hourly_rate_cents: 100.5 },
      { mode: "horaire", hourly_rate_cents: 100_000_001 },
      { mode: "forfait", flat_fee_cents: 100_000_001 },
      { mode: "resultat", success_fee_pct: 100.1 },
      { mode: "resultat", success_fee_pct: -1 },
      { mode: "horaire", vat_rate_pct: 101 },
      { mode: "horaire", signed_at: "2026-02-30" },
      { mode: "horaire", notes: "x".repeat(5001) },
    ];
    for (const body of bad) expectStatus(await handlePutFeeAgreement(SAMPLE_CASE.id, body, TOKEN, ctx), 400);
    expect(feeAgreements.get({ cabinet_id: "cab-1", case_id: SAMPLE_CASE.id })).toBeNull();
    for (const body of [
      { mode: "horaire", hourly_rate_cents: 0 },
      { mode: "forfait", flat_fee_cents: 100_000_000 },
      { mode: "resultat", success_fee_pct: 100, vat_rate_pct: 0 },
    ]) expect((await handlePutFeeAgreement(SAMPLE_CASE.id, body, TOKEN, ctx)).ok).toBe(true);
  });

  it("autre cabinet / affaire inconnue → 404 ; id invalide → 400 ; sans jeton → 401 ; store absent → 500", async () => {
    const { ctx, feeAgreements } = setup();
    expectStatus(await handleGetFeeAgreement(OTHER_CASE, TOKEN, ctx), 404);
    expectStatus(await handlePutFeeAgreement(OTHER_CASE, { mode: "horaire" }, TOKEN, ctx), 404);
    expect(feeAgreements.get({ cabinet_id: "cab-2", case_id: OTHER_CASE })).toBeNull();
    expectStatus(await handleGetFeeAgreement("../x", TOKEN, ctx), 400);
    expectStatus(await handleGetFeeAgreement(SAMPLE_CASE.id, null, ctx), 401);
    (ctx as { feeAgreements: unknown }).feeAgreements = null;
    expectStatus(await handleGetFeeAgreement(SAMPLE_CASE.id, TOKEN, ctx), 500);
  });
});

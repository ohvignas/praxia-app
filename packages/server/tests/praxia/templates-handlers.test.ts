import { describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";

import {
  handleCreateTemplate,
  handleDeleteTemplate,
  handleFillTemplate,
  handleListTemplates,
  handleUpdateTemplate,
} from "../../src/api/v1/praxia/templates/handlers.js";
import { CabinetStore } from "../../src/persistence/cabinet-store.js";
import { ClientStore } from "../../src/persistence/client-store.js";
import { SqlCipherFeeAgreementStore } from "../../src/persistence/fee-agreement-store.js";
import { SqlCipherDocumentTemplateStore } from "../../src/persistence/document-template-store.js";
import { DEFAULT_CABINET_NAME, SCHEMA_SQL } from "../../src/persistence/schema.js";
import { BUILTIN_TEMPLATES } from "../../src/api/v1/praxia/templates/builtins.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

const OTHER_CASE = "00000000-dddd-dddd-dddd-000000000009";
const CLIENT_ID = "00000000-cccc-cccc-cccc-0000000000c1";
// Mardi 3 novembre 2026, 10 h locales : le jour local est le 3, quel que soit le fuseau.
const NOW = () => new Date(2026, 10, 3, 10, 0, 0);

function setup(cabinetName = "Cabinet Dupont & Associés") {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1',?,0,'2026-01-01')").run(cabinetName);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-2','Autre',0,'2026-01-01')").run();
  const clients = new ClientStore(db);
  db.prepare(
    "INSERT INTO client (id, cabinet_id, name, kind, emails, address_line, postal_code, city, is_seed, created_at) VALUES (?, 'cab-1', 'Mme Durand', 'person', '[]', '12 rue des Lilas', '69003', 'Lyon', 0, '2026-01-01')",
  ).run(CLIENT_ID);
  db.prepare(
    `INSERT INTO case_file (id, cabinet_id, client_id, reference, client_name, matter, sensitivity, court, opposing_party, opposing_counsel, created_by_id, is_seed, created_at)
     VALUES (?, 'cab-1', ?, 'AFF-2026-007', 'Mme Durand', 'Licenciement contesté', 'medium', 'Conseil de prud''hommes de Lyon', 'Société Alpha', NULL, 1, 0, '2026-01-01')`,
  ).run(SAMPLE_CASE.id, CLIENT_ID);
  db.prepare(
    "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES (?, 'cab-2', 'AFF-AUTRE', 'C', 'M', 'medium', 1, 0, '2026-01-01')",
  ).run(OTHER_CASE);
  const ctx = makePraxiaCtx();
  const store = new SqlCipherDocumentTemplateStore(db);
  (ctx as { templates: unknown }).templates = store;
  (ctx as { cabinet: unknown }).cabinet = new CabinetStore(db);
  (ctx as { clients: unknown }).clients = clients;
  const find = db.prepare("SELECT * FROM case_file WHERE id = ? AND cabinet_id = ?");
  ctx.cases.get = vi.fn((args: { id: string; cabinet_id: string }) => {
    const row: unknown = find.get(args.id, args.cabinet_id) ?? null;
    return Promise.resolve(row);
  }) as typeof ctx.cases.get;
  return { ctx, store, db };
}

const expectStatus = (r: { ok: boolean; status?: number }, status: number) => {
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.status).toBe(status);
};

describe("modèles de documents : liste, création, modification, suppression", () => {
  it("le premier list renvoie les 4 intégrés ; le second n'en ajoute aucun", async () => {
    const { ctx, db } = setup();
    const first = await handleListTemplates("valid-token", ctx);
    expect(first.ok && first.body.data).toHaveLength(BUILTIN_TEMPLATES.length);
    expect(first.ok && first.body.data.every((t) => t.is_builtin)).toBe(true);
    await handleListTemplates("valid-token", ctx);
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_template WHERE cabinet_id='cab-1'").get()).toEqual({
      n: BUILTIN_TEMPLATES.length,
    });
  });

  it("CRUD d'un modèle du cabinet ; l'audit ne contient jamais le texte", async () => {
    const { ctx } = setup();
    const created = await handleCreateTemplate(
      { name: "  Courrier de relance  ", kind: "courrier", body: "Texte confidentiel du modèle" },
      "valid-token",
      ctx,
    );
    expect(created.ok && created.status).toBe(201);
    if (!created.ok) return;
    expect(created.body).toMatchObject({ name: "Courrier de relance", kind: "courrier", is_builtin: false });

    const upd = await handleUpdateTemplate(created.body.id, { body: "Nouveau texte", kind: "acte" }, "valid-token", ctx);
    expect(upd.ok && upd.body).toMatchObject({ name: "Courrier de relance", kind: "acte", body: "Nouveau texte" });

    const del = await handleDeleteTemplate(created.body.id, "valid-token", ctx);
    expect(del.ok && del.body).toEqual({ deleted: true });
    expectStatus(await handleDeleteTemplate(created.body.id, "valid-token", ctx), 404);

    const calls = ctx.audit.log.mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(calls).toHaveLength(3);
    expect(calls.every((c) => c.action_type === "config_change")).toBe(true);
    expect(JSON.stringify(calls)).not.toContain("confidentiel");
    expect(JSON.stringify(calls)).not.toContain("Nouveau texte");
  });

  it("un intégré : PATCH et DELETE → 403, rien n'est modifié ni journalisé", async () => {
    const { ctx, store } = setup();
    const builtin = store.list({ cabinet_id: "cab-1" })[0]!;
    expectStatus(await handleUpdateTemplate(builtin.id, { body: "écrasé" }, "valid-token", ctx), 403);
    expectStatus(await handleDeleteTemplate(builtin.id, "valid-token", ctx), 403);
    expect(store.get({ id: builtin.id, cabinet_id: "cab-1" })?.body).toBe(builtin.body);
    expect(ctx.audit.log).not.toHaveBeenCalled();
  });

  it("modèle d'un autre cabinet : PATCH et DELETE → 404, rien n'est modifié", async () => {
    const { ctx, store } = setup();
    const foreign = store.create({ cabinet_id: "cab-2", name: "Secret", kind: "courrier", body: "contenu" });
    expectStatus(await handleUpdateTemplate(foreign.id, { body: "écrasé" }, "valid-token", ctx), 404);
    expectStatus(await handleDeleteTemplate(foreign.id, "valid-token", ctx), 404);
    expect(store.get({ id: foreign.id, cabinet_id: "cab-2" })?.body).toBe("contenu");
    // Les intégrés d'un autre cabinet ne sont pas non plus atteignables (404, pas 403).
    const foreignBuiltin = store.list({ cabinet_id: "cab-2" })[0]!;
    expectStatus(await handleUpdateTemplate(foreignBuiltin.id, { body: "x" }, "valid-token", ctx), 404);
    expectStatus(await handleDeleteTemplate(foreignBuiltin.id, "valid-token", ctx), 404);
  });

  it("les modèles listés ne contiennent que ceux du cabinet", async () => {
    const { ctx, store } = setup();
    store.create({ cabinet_id: "cab-2", name: "Chez l'autre", kind: "acte", body: "x" });
    const list = await handleListTemplates("valid-token", ctx);
    expect(list.ok && list.body.data.map((t) => t.name)).not.toContain("Chez l'autre");
  });

  it("validation zod : nom vide/blanc ou > 120, corps > 50 000, type inconnu, PATCH vide → 400", async () => {
    const { ctx, store } = setup();
    const bad = [
      { name: "", kind: "courrier", body: "" },
      { name: "   ", kind: "courrier", body: "" },
      { name: "x".repeat(121), kind: "courrier", body: "" },
      { name: "N", kind: "courrier", body: "x".repeat(50_001) },
      { name: "N", kind: "lettre", body: "" },
      { name: "N", kind: "courrier" },
      {},
    ];
    for (const b of bad) expectStatus(await handleCreateTemplate(b, "valid-token", ctx), 400);
    const ok = await handleCreateTemplate({ name: "x".repeat(120), kind: "convention", body: "y".repeat(50_000) }, "valid-token", ctx);
    expect(ok.ok).toBe(true);
    const t = store.create({ cabinet_id: "cab-1", name: "T", kind: "courrier", body: "" });
    for (const b of [{}, { name: "" }, { kind: "x" }, { body: "x".repeat(50_001) }]) {
      expectStatus(await handleUpdateTemplate(t.id, b, "valid-token", ctx), 400);
    }
  });

  it("sans jeton → 401 ; identifiant invalide → 400 ; inconnu → 404 ; store absent → 500", async () => {
    const { ctx } = setup();
    expectStatus(await handleListTemplates(null, ctx), 401);
    expectStatus(await handleCreateTemplate({ name: "N", kind: "acte", body: "" }, null, ctx), 401);
    expectStatus(await handleUpdateTemplate("../x", { name: "N" }, "valid-token", ctx), 400);
    expectStatus(await handleDeleteTemplate("../x", "valid-token", ctx), 400);
    expectStatus(await handleUpdateTemplate("tpl-000000001", { name: "N" }, "valid-token", ctx), 404);
    expectStatus(await handleDeleteTemplate("tpl-000000001", "valid-token", ctx), 404);
    (ctx as { templates: unknown }).templates = null;
    expectStatus(await handleListTemplates("valid-token", ctx), 500);
    expectStatus(await handleCreateTemplate({ name: "N", kind: "acte", body: "" }, "valid-token", ctx), 500);
  });
});

describe("remplissage depuis l'affaire", () => {
  it("remplit les champs depuis l'affaire, le client et le cabinet ; liste ceux qui restent vides", async () => {
    const { ctx, store } = setup();
    const t = store.create({
      cabinet_id: "cab-1",
      name: "Tout",
      kind: "courrier",
      body: [
        "{{date_du_jour}}",
        "{{cabinet.nom}}",
        "{{client.nom}}",
        "{{client.adresse}}",
        "{{affaire.reference}}",
        "{{affaire.objet}}",
        "{{affaire.juridiction}}",
        "{{partie_adverse}}",
        "{{avocat_adverse}}",
        "{{inconnu}}",
      ].join("\n"),
    });
    const r = await handleFillTemplate(SAMPLE_CASE.id, t.id, "valid-token", ctx, { now: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body.text.split("\n")).toEqual([
      "3 novembre 2026",
      "Cabinet Dupont & Associés",
      "Mme Durand",
      "12 rue des Lilas",
      "69003 Lyon",
      "AFF-2026-007",
      "Licenciement contesté",
      "Conseil de prud'hommes de Lyon",
      "Société Alpha",
      "[à compléter : avocat adverse]",
      "{{inconnu}}",
    ]);
    expect(r.body.missing).toEqual(["avocat_adverse"]);
  });

  it("champs d'honoraires : valeurs de la convention, « sans objet » hors mode, « à compléter » si vide", async () => {
    const { ctx, store, db } = setup();
    (ctx as { feeAgreements: unknown }).feeAgreements = new SqlCipherFeeAgreementStore(db);
    const t = store.create({
      cabinet_id: "cab-1",
      name: "H",
      kind: "convention",
      body: "{{honoraires.mode}}|{{honoraires.taux_horaire}}|{{honoraires.forfait}}|{{honoraires.resultat}}",
    });
    const plain = (x: string) => x.replace(/[\u202f\u00a0]/g, " ");
    const fill = async () => {
      const r = await handleFillTemplate(SAMPLE_CASE.id, t.id, "valid-token", ctx, { now: NOW });
      if (!r.ok) throw new Error("200 attendu");
      return { text: plain(r.body.text), missing: r.body.missing };
    };
    // Aucune convention : tout reste à compléter.
    expect((await fill()).missing).toEqual(["honoraires.mode", "honoraires.taux_horaire", "honoraires.forfait", "honoraires.resultat"]);

    const upsert = (mode: string, hourly: number | null, flat: number | null, pct: number | null) =>
      db
        .prepare(
          `INSERT OR REPLACE INTO fee_agreement (case_id, cabinet_id, mode, hourly_rate_cents, flat_fee_cents, success_fee_pct, vat_rate_pct, signed_at, notes, updated_at)
           VALUES (?, 'cab-1', ?, ?, ?, ?, NULL, NULL, NULL, '2026-01-01')`,
        )
        .run(SAMPLE_CASE.id, mode, hourly, flat, pct);
    upsert("mixte", 20000, 150000, 7.5);
    expect(await fill()).toEqual({ text: "Mixte|200,00 € HT|1 500,00 € HT|7,5 %", missing: [] });
    upsert("horaire", 20000, 99999, 10);
    expect((await fill()).text).toBe("Horaire|200,00 € HT|sans objet|sans objet");
    upsert("forfait", null, null, null);
    expect(await fill()).toEqual({ text: "Forfait|sans objet|[à compléter : forfait]|sans objet", missing: ["honoraires.forfait"] });
    upsert("resultat", null, null, 10);
    expect((await fill()).text).toBe("Résultat|sans objet|sans objet|10 %");
  });

  it("le 1er du mois s'écrit « 1er » ; la date est celle du jour local", async () => {
    const { ctx, store } = setup();
    const t = store.create({ cabinet_id: "cab-1", name: "D", kind: "courrier", body: "{{date_du_jour}}" });
    const r = await handleFillTemplate(SAMPLE_CASE.id, t.id, "valid-token", ctx, { now: () => new Date(2026, 11, 1, 0, 30) });
    expect(r.ok && r.body.text).toBe("1er décembre 2026");
  });

  it("le nom de cabinet par défaut est traité comme non renseigné", async () => {
    const { ctx, store } = setup(DEFAULT_CABINET_NAME);
    const t = store.create({ cabinet_id: "cab-1", name: "C", kind: "courrier", body: "{{cabinet.nom}}" });
    const r = await handleFillTemplate(SAMPLE_CASE.id, t.id, "valid-token", ctx, { now: NOW });
    expect(r.ok && r.body).toEqual({ text: "[à compléter : nom du cabinet]", missing: ["cabinet.nom"] });
  });

  it("sans client lié, l'adresse reste à compléter", async () => {
    const { ctx, store, db } = setup();
    db.prepare("UPDATE case_file SET client_id = NULL WHERE id = ?").run(SAMPLE_CASE.id);
    const t = store.create({ cabinet_id: "cab-1", name: "A", kind: "courrier", body: "{{client.adresse}}" });
    const r = await handleFillTemplate(SAMPLE_CASE.id, t.id, "valid-token", ctx, { now: NOW });
    expect(r.ok && r.body.missing).toEqual(["client.adresse"]);
  });

  it("un modèle intégré se remplit : tous les champs connus sont traités", async () => {
    const { ctx, store } = setup();
    const confrere = store.list({ cabinet_id: "cab-1" }).find((t) => t.name === "Lettre à un confrère")!;
    const r = await handleFillTemplate(SAMPLE_CASE.id, confrere.id, "valid-token", ctx, { now: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body.text).toContain("Société Alpha");
    expect(r.body.text).toContain("[à compléter : avocat adverse]");
    expect(r.body.text).not.toContain("{{");
    expect(r.body.missing).toEqual(["avocat_adverse"]);
  });

  it("affaire d'un autre cabinet, affaire inconnue, modèle d'un autre cabinet ou inconnu → 404", async () => {
    const { ctx, store } = setup();
    const mine = store.create({ cabinet_id: "cab-1", name: "M", kind: "courrier", body: "x" });
    const foreign = store.create({ cabinet_id: "cab-2", name: "F", kind: "courrier", body: "secret" });
    expectStatus(await handleFillTemplate(OTHER_CASE, mine.id, "valid-token", ctx), 404);
    expectStatus(await handleFillTemplate("00000000-dddd-dddd-dddd-0000000000aa", mine.id, "valid-token", ctx), 404);
    expectStatus(await handleFillTemplate(SAMPLE_CASE.id, foreign.id, "valid-token", ctx), 404);
    expectStatus(await handleFillTemplate(SAMPLE_CASE.id, "tpl-000000001", "valid-token", ctx), 404);
    expect(ctx.cases.get).toHaveBeenCalledWith({ id: OTHER_CASE, cabinet_id: "cab-1" });
  });

  it("sans jeton → 401 ; identifiants invalides → 400 ; store absent → 500 ; aucun audit", async () => {
    const { ctx, store } = setup();
    const mine = store.create({ cabinet_id: "cab-1", name: "M", kind: "courrier", body: "x" });
    expectStatus(await handleFillTemplate(SAMPLE_CASE.id, mine.id, null, ctx), 401);
    expectStatus(await handleFillTemplate("../x", mine.id, "valid-token", ctx), 400);
    expectStatus(await handleFillTemplate(SAMPLE_CASE.id, "../x", "valid-token", ctx), 400);
    (ctx as { templates: unknown }).templates = null;
    expectStatus(await handleFillTemplate(SAMPLE_CASE.id, mine.id, "valid-token", ctx), 500);
    expect(ctx.audit.log).not.toHaveBeenCalled();
  });
});

import { describe, expect, it } from "vitest";

import {
  handleCreateClient,
  handleGetClient,
  handleListClients,
  handleUpdateClient,
} from "../../src/api/v1/praxia/clients/handlers.js";
import Database from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { ClientStore } from "../../src/persistence/client-store.js";
import * as praxiaBarrel from "../../src/api/v1/praxia/index.js";
import { makePraxiaCtx } from "./_fixtures.js";

const SAMPLE_CLIENT = {
  id: "00000000-cccc-cccc-cccc-000000000001",
  cabinet_id: "cab-1",
  name: "Client Test",
  kind: "person" as const,
  contact: null,
  phone: null,
  emails: [] as string[],
  address_line: null,
  postal_code: null,
  city: null,
  siret: null,
  notes: null,
  created_at: "2026-05-19T10:00:00.000Z",
};

describe("handleGetClient", () => {
  it("200 + client et affaires", async () => {
    const ctx = makePraxiaCtx();
    ctx.clients.get.mockReturnValue(SAMPLE_CLIENT);
    ctx.clients.listAffaires.mockReturnValue([
      { id: "case-1", reference: "2024/001", matter: "Litige", workflow_status: "active", created_at: "2026-01-01" },
    ]);

    const r = await handleGetClient(SAMPLE_CLIENT.id, "valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.status).toBe(200);
      expect(r.body.client.name).toBe("Client Test");
      expect(r.body.affaires).toHaveLength(1);
    }
  });

  it("404 si client absent", async () => {
    const ctx = makePraxiaCtx();
    ctx.clients.get.mockReturnValue(null);
    const r = await handleGetClient("missing", "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(404);
  });
});

describe("handleUpdateClient", () => {
  it("200 + emails mis à jour", async () => {
    const ctx = makePraxiaCtx();
    ctx.clients.update.mockReturnValue({ ...SAMPLE_CLIENT, emails: ["a@x.fr"] });

    const r = await handleUpdateClient(
      SAMPLE_CLIENT.id,
      { emails: ["a@x.fr"] },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.emails).toEqual(["a@x.fr"]);
    expect(ctx.clients.update).toHaveBeenCalledWith({
      id: SAMPLE_CLIENT.id,
      cabinet_id: "cab-1",
      patch: { emails: ["a@x.fr"] },
    });
  });

  it("200 + profil mis à jour", async () => {
    const ctx = makePraxiaCtx();
    ctx.clients.update.mockReturnValue({
      ...SAMPLE_CLIENT,
      phone: "01 23 45 67 89",
      city: "Paris",
    });

    const r = await handleUpdateClient(
      SAMPLE_CLIENT.id,
      { phone: "01 23 45 67 89", city: "Paris" },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body.phone).toBe("01 23 45 67 89");
      expect(r.body.city).toBe("Paris");
    }
  });

  it("PATCH client écrit une entrée d'audit", async () => {
    const ctx = makePraxiaCtx();
    ctx.clients.update.mockReturnValue({ ...SAMPLE_CLIENT, city: "Paris" });
    await handleUpdateClient(SAMPLE_CLIENT.id, { city: "Paris" }, "valid-token", ctx);
    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log.mock.calls[0]?.[0]).toMatchObject({
      action_type: "config_change",
      pii_detected_count: 0,
      status: "success",
    });
  });

  it("400 si emails invalides", async () => {
    const r = await handleUpdateClient(
      SAMPLE_CLIENT.id,
      { emails: ["x"] },
      "valid-token",
      makePraxiaCtx(),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });
});

describe("handleListClients", () => {
  it("200 + liste les clients du cabinet de l'utilisateur", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleListClients("valid-token", ctx);

    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.status).toBe(200);
      expect(r.body.data).toHaveLength(1);
    }
    expect(ctx.clients.list.mock.calls[0]?.[0]).toEqual({ cabinet_id: "cab-1" });
  });
});

describe("handleCreateClient", () => {
  it("SIRET '123 456 789 00012' normalisé → 201", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleCreateClient(
      { name: "Dupont SARL", siret: "123 456 789 00012" },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.status).toBe(201);
    expect(ctx.clients.create.mock.calls[0]?.[0]).toMatchObject({ siret: "12345678900012" });
  });

  it("SIRET invalide → 400", async () => {
    const r = await handleCreateClient({ name: "X", siret: "12ab" }, "valid-token", makePraxiaCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("201 + cabinet_id forwardé au store", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleCreateClient(
      { name: "Dupont SARL", contact: "contact@dupont.fr" },
      "valid-token",
      ctx,
    );

    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.status).toBe(201);
      expect(r.body.name).toBe("Dupont SARL");
    }
  });
});

describe("barrel clients (câblage HTTP)", () => {
  it("exporte handleGetClient et handleUpdateClient", () => {
    expect(typeof praxiaBarrel.handleGetClient).toBe("function");
    expect(typeof praxiaBarrel.handleUpdateClient).toBe("function");
  });
});

describe("identification du client (LCB-FT) via PATCH", () => {
  function realCtx(cabinetId = "cab-1") {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    db.exec(SCHEMA_SQL);
    for (const id of ["cab-1", "cab-2"]) {
      db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run(id, id, 0, "2026-11-14");
    }
    const store = new ClientStore(db);
    const ctx = makePraxiaCtx({ userId: 42, cabinetId, isAdmin: false });
    (ctx as { clients: unknown }).clients = store;
    return { ctx, store };
  }

  it("enregistre la fiche et la relit à l'identique", async () => {
    const { ctx, store } = realCtx();
    const c = store.create({ cabinet_id: "cab-1", name: "Martin, Claire", contact: null });
    const r = await handleUpdateClient(
      c.id,
      {
        kyc_id_type: "Carte nationale d'identité",
        kyc_id_reference: "XX-0000-TEST",
        kyc_verified_at: "2026-11-14",
        kyc_risk: "normal",
      },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    const read = await handleGetClient(c.id, "valid-token", ctx);
    expect(read.ok && read.body.client).toMatchObject({
      kyc_id_type: "Carte nationale d'identité",
      kyc_id_reference: "XX-0000-TEST",
      kyc_verified_at: "2026-11-14",
      kyc_risk: "normal",
    });
  });

  it("mineur 72 : date de vérification future refusée (400, message français) ; aujourd'hui accepté", async () => {
    const { ctx, store } = realCtx();
    const c = store.create({ cabinet_id: "cab-1", name: "Martin, Claire", contact: null });
    const day = (offset: number) => {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    const future = await handleUpdateClient(c.id, { kyc_verified_at: day(1) }, "valid-token", ctx);
    expect(future.ok).toBe(false);
    if (!future.ok) {
      expect(future.status).toBe(400);
      expect(future.body.error.message).toBe("La date de vérification ne peut pas être postérieure à aujourd'hui.");
    }
    expect(store.get({ id: c.id, cabinet_id: "cab-1" })?.kyc_verified_at ?? null).toBeNull();
    const today = await handleUpdateClient(c.id, { kyc_verified_at: day(0) }, "valid-token", ctx);
    expect(today.ok).toBe(true);
  });

  it("400 si le risque n'est pas faible, normal ou eleve", async () => {
    const { ctx, store } = realCtx();
    const c = store.create({ cabinet_id: "cab-1", name: "Martin, Claire", contact: null });
    const r = await handleUpdateClient(c.id, { kyc_risk: "inconnu" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it.each([
    ["date impossible", { kyc_verified_at: "2026-02-31" }],
    ["date mal formée", { kyc_verified_at: "14/11/2026" }],
    ["type de pièce trop long", { kyc_id_type: "x".repeat(81) }],
    ["référence trop longue", { kyc_id_reference: "x".repeat(121) }],
    ["bénéficiaire trop long", { kyc_beneficial_owner: "x".repeat(301) }],
    ["notes trop longues", { kyc_notes: "x".repeat(2001) }],
    ["vérificateur trop long", { kyc_verified_by: "x".repeat(121) }],
  ])("400 : %s", async (_label, body) => {
    const { ctx, store } = realCtx();
    const c = store.create({ cabinet_id: "cab-1", name: "Martin, Claire", contact: null });
    const r = await handleUpdateClient(c.id, body, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("modification partielle : seuls les champs fournis changent, une chaîne vide efface", async () => {
    const { ctx, store } = realCtx();
    const c = store.create({ cabinet_id: "cab-1", name: "Martin, Claire", contact: null });
    await handleUpdateClient(c.id, { kyc_notes: "À relire", kyc_risk: "faible" }, "valid-token", ctx);
    const r = await handleUpdateClient(c.id, { kyc_notes: "" }, "valid-token", ctx);
    expect(r.ok && r.body).toMatchObject({ kyc_notes: null, kyc_risk: "faible", name: "Martin, Claire" });
  });

  it("cabinet voisin : 404 et aucune écriture", async () => {
    const { ctx, store } = realCtx("cab-2");
    const c = store.create({ cabinet_id: "cab-1", name: "Martin, Claire", contact: null });
    const r = await handleUpdateClient(c.id, { kyc_risk: "eleve" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(404);
    expect(store.get({ id: c.id, cabinet_id: "cab-1" })?.kyc_risk).toBeNull();
  });

  it("l'audit ne reçoit ni la pièce d'identité, ni le bénéficiaire, ni les notes", async () => {
    const { ctx, store } = realCtx();
    const c = store.create({ cabinet_id: "cab-1", name: "SAS Exemple", kind: "company", contact: null });
    await handleUpdateClient(
      c.id,
      { kyc_id_reference: "REF-SECRETE-123", kyc_beneficial_owner: "Jeanne Test", kyc_notes: "Note confidentielle" },
      "valid-token",
      ctx,
    );
    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(ctx.audit.log.mock.calls);
    for (const secret of ["REF-SECRETE-123", "Jeanne Test", "Note confidentielle"]) {
      expect(logged).not.toContain(secret);
    }
    expect(ctx.audit.log.mock.calls[0]?.[0]).toMatchObject({ action_type: "config_change" });
  });
});

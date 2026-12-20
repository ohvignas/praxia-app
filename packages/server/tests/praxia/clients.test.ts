import { describe, expect, it } from "vitest";

import {
  handleCreateClient,
  handleListClients,
} from "../../src/api/v1/praxia/clients/handlers.js";
import { makePraxiaCtx } from "./_fixtures.js";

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

  it("401 sans token valide", async () => {
    const r = await handleListClients(null, makePraxiaCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("500 si la base chiffrée n'est pas montée (clients absent)", async () => {
    const ctx = makePraxiaCtx();
    ctx.clients = null as never;
    const r = await handleListClients("valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(500);
  });
});

describe("handleCreateClient", () => {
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
    const arg = ctx.clients.create.mock.calls[0]?.[0] as {
      cabinet_id: string;
      name: string;
      contact: string | null;
    };
    expect(arg.cabinet_id).toBe("cab-1");
    expect(arg.name).toBe("Dupont SARL");
    expect(arg.contact).toBe("contact@dupont.fr");
  });

  it("201 + contact null quand non fourni", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleCreateClient({ name: "Solo" }, "valid-token", ctx);

    expect(r.ok).toBe(true);
    const arg = ctx.clients.create.mock.calls[0]?.[0] as { contact: string | null };
    expect(arg.contact).toBeNull();
  });

  it("400 si name manquant", async () => {
    const r = await handleCreateClient({ contact: "x" }, "valid-token", makePraxiaCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("201 + forward kind/phone/email/address/siret/notes (payload UI)", async () => {
    const ctx = makePraxiaCtx();
    const r = await handleCreateClient(
      {
        name: "Me Dupont Audit Cloud",
        kind: "person",
        contact: null,
        phone: "01 42 00 00 18",
        email: "dupont.audit@cabinet-demo.fr",
        address_line: "12 rue de la Paix",
        postal_code: "75002",
        city: "Paris",
        siret: null,
        notes: null,
      },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.status).toBe(201);
    const arg = ctx.clients.create.mock.calls[0]?.[0] as {
      kind?: string;
      phone?: string | null;
      emails?: string[];
      address_line?: string | null;
      postal_code?: string | null;
      city?: string | null;
    };
    expect(arg.kind).toBe("person");
    expect(arg.phone).toBe("01 42 00 00 18");
    expect(arg.emails).toEqual(["dupont.audit@cabinet-demo.fr"]);
    expect(arg.address_line).toBe("12 rue de la Paix");
    expect(arg.city).toBe("Paris");
  });

  it("400 si clé vraiment inconnue", async () => {
    const r = await handleCreateClient(
      { name: "X", unexpected_field: true },
      "valid-token",
      makePraxiaCtx(),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("500 si la base chiffrée n'est pas montée", async () => {
    const ctx = makePraxiaCtx();
    ctx.clients = null as never;
    const r = await handleCreateClient({ name: "X" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(500);
  });
});

import { describe, expect, it, vi } from "vitest";

import { handleGetProfile, handleUpdateProfile } from "../../src/api/v1/praxia/profile/handlers.js";
import type { ProfileRecord, ProfileStoreApi } from "../../src/api/v1/praxia/context.js";
import { makePraxiaCtx } from "./_fixtures.js";

function emptyRecord(cabinet_id: string): ProfileRecord {
  return { cabinet_id, display_name: "", barreau: "", toque: "", specialties: [], phone: "", email: "", updated_at: null };
}

function withProfile() {
  const ctx = makePraxiaCtx();
  const store = {
    get: vi.fn((args: { cabinet_id: string }) => emptyRecord(args.cabinet_id)),
    upsert: vi.fn((input: Omit<ProfileRecord, "updated_at">) => ({ ...input, updated_at: "2026-06-01T00:00:00.000Z" })),
  } satisfies ProfileStoreApi;
  (ctx as { profile?: ProfileStoreApi | null }).profile = store;
  return { ctx, store };
}

describe("handleGetProfile", () => {
  it("200 + profil vide quand rien n'est encore enregistré", async () => {
    const { ctx, store } = withProfile();
    const r = await handleGetProfile("valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.display_name).toBe("");
    expect(store.get.mock.calls[0]?.[0]).toEqual({ cabinet_id: "cab-1" });
  });

  it("401 sans token valide", async () => {
    const { ctx } = withProfile();
    const r = await handleGetProfile(null, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("500 si le store profil est absent", async () => {
    const ctx = makePraxiaCtx();
    (ctx as { profile?: ProfileStoreApi | null }).profile = null;
    const r = await handleGetProfile("valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(500);
  });
});

describe("handleUpdateProfile", () => {
  it("200 + upsert scopé cabinet_id de l'identité", async () => {
    const { ctx, store } = withProfile();
    const r = await handleUpdateProfile(
      { display_name: "Me Dupont", barreau: "Paris", toque: "C1", specialties: ["Pénal"], phone: "0100", email: "d@x.fr" },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.display_name).toBe("Me Dupont");
    expect(store.upsert.mock.calls[0]?.[0]).toMatchObject({ cabinet_id: "cab-1", specialties: ["Pénal"] });
    expect(ctx.audit.log).toHaveBeenCalledOnce();
  });

  it("200 + champs par défaut quand body minimal", async () => {
    const { ctx, store } = withProfile();
    const r = await handleUpdateProfile({}, "valid-token", ctx);
    expect(r.ok).toBe(true);
    expect(store.upsert.mock.calls[0]?.[0]).toMatchObject({ display_name: "", specialties: [] });
  });

  it("400 si specialties n'est pas un tableau de chaînes", async () => {
    const { ctx } = withProfile();
    const r = await handleUpdateProfile({ specialties: [123] }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });
});

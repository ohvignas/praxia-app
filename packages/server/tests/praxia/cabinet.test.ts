import { describe, expect, it, vi } from "vitest";

import { handleGetCabinet, handleUpdateCabinet } from "../../src/api/v1/praxia/cabinet/handlers.js";
import type { CabinetStoreApi } from "../../src/api/v1/praxia/context.js";
import { makePraxiaCtx } from "./_fixtures.js";

function withCabinet() {
  const ctx = makePraxiaCtx();
  const store = {
    get: vi.fn((id: string) =>
      id === "cab-1" ? { id, name: "Cabinet Test", jurisdiction_id: "FR", created_at: "2026-05-19T10:00:00.000Z" } : null,
    ),
    update: vi.fn((input: { id: string; name: string; jurisdiction_id: string | null }) => ({
      ...input,
      created_at: "2026-05-19T10:00:00.000Z",
    })),
  } satisfies CabinetStoreApi;
  (ctx as { cabinet?: CabinetStoreApi | null }).cabinet = store;
  return { ctx, store };
}

describe("handleGetCabinet", () => {
  it("200 + retourne le cabinet de l'utilisateur", async () => {
    const { ctx, store } = withCabinet();
    const r = await handleGetCabinet("valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.name).toBe("Cabinet Test");
    expect(store.get.mock.calls[0]?.[0]).toBe("cab-1");
  });

  it("401 sans token valide", async () => {
    const { ctx } = withCabinet();
    const r = await handleGetCabinet(null, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("500 si le store cabinet est absent", async () => {
    const ctx = makePraxiaCtx();
    (ctx as { cabinet?: CabinetStoreApi | null }).cabinet = null;
    const r = await handleGetCabinet("valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(500);
  });
});

describe("handleUpdateCabinet", () => {
  it("200 + scope cabinet_id de l'identité (jamais du body)", async () => {
    const { ctx, store } = withCabinet();
    const r = await handleUpdateCabinet({ name: "Nouveau", jurisdiction_id: "CA-QC" }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.name).toBe("Nouveau");
    expect(store.update.mock.calls[0]?.[0]).toMatchObject({ id: "cab-1", name: "Nouveau", jurisdiction_id: "CA-QC" });
    expect(ctx.audit.log).toHaveBeenCalledOnce();
  });

  it("400 si name vide", async () => {
    const { ctx } = withCabinet();
    const r = await handleUpdateCabinet({ name: "", jurisdiction_id: null }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("jurisdiction_id par défaut null si omis", async () => {
    const { ctx, store } = withCabinet();
    await handleUpdateCabinet({ name: "Solo" }, "valid-token", ctx);
    expect(store.update.mock.calls[0]?.[0]).toMatchObject({ jurisdiction_id: null });
  });
});

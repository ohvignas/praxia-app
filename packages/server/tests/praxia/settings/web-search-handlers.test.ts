import { describe, expect, it, vi } from "vitest";

import {
  handleGetWebSearchSettings,
  handlePutWebSearchSettings,
} from "../../../src/api/v1/praxia/settings/web-search-handlers.js";
import type {
  WebSearchSettings,
  WebSearchSettingsStoreApi,
} from "../../../src/persistence/web-search-settings-store.js";
import { makePraxiaCtx } from "../_fixtures.js";

/** ctx + faux store en mémoire (1 réglage par cabinet) pour piloter get/set. */
function withWebSearchStore(initial?: WebSearchSettings) {
  const ctx = makePraxiaCtx();
  let state: WebSearchSettings = initial ?? { provider: "duckduckgo", perplexityKey: null };
  const store = {
    get: vi.fn((_args: { cabinet_id: string }) => state),
    set: vi.fn((args: { cabinet_id: string; provider: WebSearchSettings["provider"]; perplexityKey?: string | null }) => {
      const perplexityKey =
        args.perplexityKey === undefined ? state.perplexityKey : args.perplexityKey;
      state = { provider: args.provider, perplexityKey };
    }),
  } satisfies WebSearchSettingsStoreApi;
  (ctx as { webSearchSettings?: WebSearchSettingsStoreApi | null }).webSearchSettings = store;
  return { ctx, store };
}

describe("handleGetWebSearchSettings", () => {
  it("200 + défaut DuckDuckGo / pas de clé quand rien n'est enregistré", async () => {
    const { ctx, store } = withWebSearchStore();
    const r = await handleGetWebSearchSettings("valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body).toEqual({ provider: "duckduckgo", hasPerplexityKey: false });
    expect(store.get.mock.calls[0]?.[0]).toEqual({ cabinet_id: "cab-1" });
  });

  it("200 + hasPerplexityKey true quand une clé est enregistrée (mais jamais la clé brute)", async () => {
    const { ctx } = withWebSearchStore({ provider: "perplexity", perplexityKey: "pplx-SECRET-123" }); // gitleaks:allow
    const r = await handleGetWebSearchSettings("valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body).toEqual({ provider: "perplexity", hasPerplexityKey: true });
      expect(JSON.stringify(r.body)).not.toContain("pplx-SECRET-123");
    }
  });

  it("401 sans token valide", async () => {
    const { ctx } = withWebSearchStore();
    const r = await handleGetWebSearchSettings(null, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("500 si le store réglages est absent", async () => {
    const ctx = makePraxiaCtx();
    (ctx as { webSearchSettings?: WebSearchSettingsStoreApi | null }).webSearchSettings = null;
    const r = await handleGetWebSearchSettings("valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(500);
  });
});

describe("handlePutWebSearchSettings", () => {
  it("200 + set scopé cabinet avec la clé ; la réponse ne contient JAMAIS la clé brute", async () => {
    const { ctx, store } = withWebSearchStore();
    const r = await handlePutWebSearchSettings(
      { provider: "perplexity", perplexityKey: "pplx-SECRET-123" }, // gitleaks:allow
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.body).toEqual({ provider: "perplexity", hasPerplexityKey: true });
      // SÉCURITÉ : la clé brute ne doit jamais transiter dans la réponse JSON.
      expect(JSON.stringify(r.body)).not.toContain("pplx-SECRET-123");
    }
    expect(store.set.mock.calls[0]?.[0]).toEqual({
      cabinet_id: "cab-1",
      provider: "perplexity",
      perplexityKey: "pplx-SECRET-123", // gitleaks:allow
    });
    expect(ctx.audit.log).toHaveBeenCalledOnce();
  });

  it("200 + bascule DuckDuckGo sans toucher à la clé quand perplexityKey absent", async () => {
    const { ctx, store } = withWebSearchStore({ provider: "perplexity", perplexityKey: "pplx-KEEP" });
    const r = await handlePutWebSearchSettings({ provider: "duckduckgo" }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    // perplexityKey non transmis → la clé existante est conservée (toujours hasPerplexityKey:true).
    if (r.ok) expect(r.body).toEqual({ provider: "duckduckgo", hasPerplexityKey: true });
    expect(store.set.mock.calls[0]?.[0]).toEqual({ cabinet_id: "cab-1", provider: "duckduckgo" });
  });

  it("200 + perplexityKey:null EFFACE la clé enregistrée (hasPerplexityKey → false)", async () => {
    const { ctx, store } = withWebSearchStore({ provider: "perplexity", perplexityKey: "pplx-OLD" });
    const r = await handlePutWebSearchSettings(
      { provider: "duckduckgo", perplexityKey: null },
      "valid-token",
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body).toEqual({ provider: "duckduckgo", hasPerplexityKey: false });
    expect(store.set.mock.calls[0]?.[0]).toEqual({
      cabinet_id: "cab-1",
      provider: "duckduckgo",
      perplexityKey: null,
    });
  });

  it("400 si le provider est invalide", async () => {
    const { ctx } = withWebSearchStore();
    const r = await handlePutWebSearchSettings({ provider: "google" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("401 sans token valide", async () => {
    const { ctx } = withWebSearchStore();
    const r = await handlePutWebSearchSettings({ provider: "duckduckgo" }, null, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("500 si le store réglages est absent", async () => {
    const ctx = makePraxiaCtx();
    (ctx as { webSearchSettings?: WebSearchSettingsStoreApi | null }).webSearchSettings = null;
    const r = await handlePutWebSearchSettings({ provider: "duckduckgo" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(500);
  });
});

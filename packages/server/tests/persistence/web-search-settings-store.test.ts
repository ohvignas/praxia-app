import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deriveKey, generateSalt } from "@praxia/storage";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { WebSearchSettingsStore } from "../../src/persistence/web-search-settings-store.js";

function db() {
  const key = deriveKey("k", generateSalt());
  return openPraxiaDb({ path: join(mkdtempSync(join(tmpdir(), "praxia-websearch-")), "praxia.db"), key });
}

describe("WebSearchSettingsStore", () => {
  it("returns the DuckDuckGo default when no row exists", () => {
    const store = new WebSearchSettingsStore(db());
    expect(store.get({ cabinet_id: "cab-x" })).toEqual({ provider: "duckduckgo", perplexityKey: null });
  });

  it("stores the Perplexity provider with its key and reads it back", () => {
    const store = new WebSearchSettingsStore(db());
    store.set({ cabinet_id: "cab-1", provider: "perplexity", perplexityKey: "pk-secret" });
    expect(store.get({ cabinet_id: "cab-1" })).toEqual({ provider: "perplexity", perplexityKey: "pk-secret" });
  });

  it("keeps the existing key when set is called without perplexityKey (undefined)", () => {
    const store = new WebSearchSettingsStore(db());
    store.set({ cabinet_id: "cab-1", provider: "perplexity", perplexityKey: "pk-secret" });
    // Change only the provider; the key must be preserved.
    store.set({ cabinet_id: "cab-1", provider: "duckduckgo" });
    expect(store.get({ cabinet_id: "cab-1" })).toEqual({ provider: "duckduckgo", perplexityKey: "pk-secret" });
  });

  it("clears the key when perplexityKey is null", () => {
    const store = new WebSearchSettingsStore(db());
    store.set({ cabinet_id: "cab-1", provider: "perplexity", perplexityKey: "pk-secret" });
    store.set({ cabinet_id: "cab-1", provider: "duckduckgo", perplexityKey: null });
    expect(store.get({ cabinet_id: "cab-1" })).toEqual({ provider: "duckduckgo", perplexityKey: null });
  });

  it("upsert is idempotent on cabinet_id (updates, does not duplicate)", () => {
    const store = new WebSearchSettingsStore(db());
    store.set({ cabinet_id: "cab-1", provider: "perplexity", perplexityKey: "a" });
    store.set({ cabinet_id: "cab-1", provider: "perplexity", perplexityKey: "b" });
    expect(store.get({ cabinet_id: "cab-1" })).toEqual({ provider: "perplexity", perplexityKey: "b" });
  });

  it("does not leak settings across cabinets", () => {
    const store = new WebSearchSettingsStore(db());
    store.set({ cabinet_id: "cab-a", provider: "perplexity", perplexityKey: "pk-a" });
    expect(store.get({ cabinet_id: "cab-b" })).toEqual({ provider: "duckduckgo", perplexityKey: null });
  });
});

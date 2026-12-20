import { apiFetch } from "./client";

export type WebSearchProvider = "duckduckgo" | "perplexity";

export interface WebSearchSettingsView {
  provider: WebSearchProvider;
  /** True when a Perplexity key is stored. The key itself is NEVER returned. */
  hasPerplexityKey: boolean;
}

export const getWebSearchSettings = () =>
  apiFetch<WebSearchSettingsView>("/v1/settings/web-search");

// Send `perplexityKey` ONLY when the user (re)types it; omitting it preserves
// any existing stored key instead of overwriting it.
export const putWebSearchSettings = (body: {
  provider: WebSearchProvider;
  perplexityKey?: string;
}) =>
  apiFetch<WebSearchSettingsView>("/v1/settings/web-search", {
    method: "PUT",
    body: JSON.stringify(body),
  });

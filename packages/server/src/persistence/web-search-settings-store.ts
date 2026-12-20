import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

/** Moteur de recherche web du cabinet : DuckDuckGo (gratuit, défaut) ou Perplexity (clé du cabinet). */
export type WebSearchProvider = "duckduckgo" | "perplexity";

/** Réglage recherche web d'un cabinet. La clé Perplexity n'est jamais exposée hors du serveur. */
export interface WebSearchSettings {
  provider: WebSearchProvider;
  perplexityKey: string | null;
}

export interface WebSearchSettingsStoreApi {
  /** Retourne le réglage du cabinet, ou le défaut DuckDuckGo (jamais null) si absent. */
  get(args: { cabinet_id: string }): WebSearchSettings;
  /**
   * Crée ou met à jour le réglage (upsert sur cabinet_id). Sémantique de la clé :
   * - `perplexityKey` absent (undefined) → la clé existante est conservée (on change seulement le provider) ;
   * - `perplexityKey === null` → la clé est effacée ;
   * - `perplexityKey` string → la clé est stockée.
   */
  set(args: { cabinet_id: string; provider: WebSearchProvider; perplexityKey?: string | null }): void;
}

interface WebSearchSettingsRow {
  provider: string;
  perplexity_key_blob: string | null;
}

function normalizeProvider(raw: string): WebSearchProvider {
  return raw === "perplexity" ? "perplexity" : "duckduckgo";
}

export class WebSearchSettingsStore implements WebSearchSettingsStoreApi {
  constructor(private readonly db: DatabaseType) {}

  get(args: { cabinet_id: string }): WebSearchSettings {
    const row = this.db
      .prepare("SELECT provider, perplexity_key_blob FROM web_search_settings WHERE cabinet_id = ?")
      .get(args.cabinet_id) as WebSearchSettingsRow | undefined;
    if (!row) return { provider: "duckduckgo", perplexityKey: null };
    return { provider: normalizeProvider(row.provider), perplexityKey: row.perplexity_key_blob };
  }

  set(args: { cabinet_id: string; provider: WebSearchProvider; perplexityKey?: string | null }): void {
    // undefined → conserver la clé existante ; null → effacer ; string → stocker.
    const keyBlob =
      args.perplexityKey === undefined
        ? this.get({ cabinet_id: args.cabinet_id }).perplexityKey
        : args.perplexityKey;
    const updated_at = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO web_search_settings (cabinet_id, provider, perplexity_key_blob, updated_at)
         VALUES (?,?,?,?)
         ON CONFLICT(cabinet_id) DO UPDATE SET
           provider = excluded.provider,
           perplexity_key_blob = excluded.perplexity_key_blob,
           updated_at = excluded.updated_at`,
      )
      .run(args.cabinet_id, args.provider, keyBlob, updated_at);
  }
}

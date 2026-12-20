// Types publics — recherche web 3 niveaux.
import type { PiiEntity } from "@praxia/pii-detector";

export type SearchLevel = "n1_legal_source" | "n2_search_api" | "n3_scrape_url";

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
  citation?: string;
}

export interface SearchResult {
  level: SearchLevel;
  query: string;
  sanitizedQuery: string;
  hits: readonly SearchHit[];
}

/** Interface du reformulateur de prompt — LLM injecté. */
export interface PromptSanitizerLlm {
  /**
   * Reformule un prompt potentiellement chargé en PII en question publique
   * générique (jurisprudence, droit, etc.) sans contexte client.
   */
  rewrite(prompt: string): Promise<string>;
}

export class WebSearchBlockedError extends Error {
  public readonly piiHits: readonly PiiEntity[];

  constructor(piiHits: readonly PiiEntity[]) {
    super(
      `[praxia-web-search] PII résiduelles détectées (${piiHits
        .map((e) => e.type)
        .join(",")}) — requête bloquée`,
    );
    this.name = "WebSearchBlockedError";
    this.piiHits = piiHits;
  }
}

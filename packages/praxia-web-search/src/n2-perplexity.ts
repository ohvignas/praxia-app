// N2 — Perplexity API.
// Docs : https://docs.perplexity.ai/api-reference
//
// La clé API est passée à la construction (récupérée du Keychain par le caller).
import type { SearchHit } from "./types.js";

const PERPLEXITY_URL = "https://api.perplexity.ai/chat/completions";

export interface PerplexityOptions {
  apiKey: string;
  model?: string;
  /** Si fourni, restreint la recherche à ces domaines. */
  searchDomainFilter?: readonly string[];
}

interface PerplexityResponse {
  choices: { message: { content: string } }[];
  citations?: { title?: string; url: string; snippet?: string }[];
}

export class PerplexitySearch {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly searchDomainFilter: readonly string[] | undefined;

  constructor(options: PerplexityOptions) {
    if (!options.apiKey) {
      throw new Error("[praxia-web-search] Perplexity apiKey is required");
    }
    this.apiKey = options.apiKey;
    this.model = options.model ?? "sonar";
    this.searchDomainFilter = options.searchDomainFilter;
  }

  async search(query: string): Promise<readonly SearchHit[]> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages: [
        { role: "system", content: "Tu fournis des citations juridiques avec URL." },
        { role: "user", content: query },
      ],
      return_citations: true,
    };
    if (this.searchDomainFilter) {
      body["search_domain_filter"] = this.searchDomainFilter;
    }
    const res = await fetch(PERPLEXITY_URL, {
      method: "POST",
      headers: {
        "authorization": `Bearer ${this.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`[praxia-web-search] Perplexity HTTP ${res.status}`);
    }
    const json = (await res.json()) as PerplexityResponse;
    return (json.citations ?? []).map((c) => ({
      title: c.title ?? c.url,
      url: c.url,
      snippet: c.snippet ?? "",
    }));
  }
}

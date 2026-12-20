// N2b — DuckDuckGo (HTML endpoint, gratuit, sans clé).
//
// On interroge le endpoint `html.duckduckgo.com/html/` (POST form `q=...`) et on
// parse le HTML avec cheerio. Aucune clé API. Le host est whitelisté côté firewall.
//
// NB : DDG renvoie soit une URL directe dans `a.result__a@href`, soit un lien de
// redirection `//duckduckgo.com/l/?uddg=<URL encodée>` selon l'IP / la région /
// le rate-limit. Le parseur gère les deux cas.
import { load } from "cheerio";

import type { SearchHit } from "./types.js";

const DUCKDUCKGO_URL = "https://html.duckduckgo.com/html/";
const DEFAULT_MAX_RESULTS = 8;

/**
 * Normalise un href de résultat DDG en URL http(s) absolue.
 * - lien de redirection `…?uddg=<encoded>` → décode le paramètre `uddg`
 * - lien protocol-relative `//host/...` → préfixe `https:`
 * - URL directe `https://…` → telle quelle
 * Renvoie `null` si l'URL n'est pas http(s).
 */
function normalizeResultUrl(rawHref: string): string | null {
  let url = rawHref.trim();
  if (!url) return null;
  const uddg = /[?&]uddg=([^&]+)/.exec(url);
  if (uddg?.[1]) {
    url = decodeURIComponent(uddg[1]);
  } else if (url.startsWith("//")) {
    url = `https:${url}`;
  }
  return url.startsWith("http://") || url.startsWith("https://") ? url : null;
}

/**
 * Parseur pur (testable sans réseau) : extrait les résultats du HTML DDG.
 * Ignore les entrées sans titre ou sans URL http(s) valide.
 */
export function parseDuckDuckGoHtml(html: string): SearchHit[] {
  const $ = load(html);
  const hits: SearchHit[] = [];
  $(".result").each((_, el) => {
    const anchor = $(el).find("a.result__a").first();
    const title = anchor.text().trim();
    const url = normalizeResultUrl(anchor.attr("href") ?? "");
    if (!title || !url) return;
    const snippet = $(el).find(".result__snippet").first().text().trim();
    hits.push({ title, url, snippet });
  });
  return hits;
}

export interface DuckDuckGoOptions {
  /** Nombre maximum de résultats renvoyés (défaut 8). */
  maxResults?: number;
}

export class DuckDuckGoSearch {
  private readonly maxResults: number;

  constructor(options: DuckDuckGoOptions = {}) {
    this.maxResults = options.maxResults ?? DEFAULT_MAX_RESULTS;
  }

  async search(query: string): Promise<readonly SearchHit[]> {
    const res = await fetch(DUCKDUCKGO_URL, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": "Mozilla/5.0 (Praxia)",
      },
      body: new URLSearchParams({ q: query }).toString(),
    });
    if (!res.ok) {
      throw new Error(`[praxia-web-search] DuckDuckGo HTTP ${res.status}`);
    }
    const hits = parseDuckDuckGoHtml(await res.text());
    return hits.slice(0, this.maxResults);
  }
}

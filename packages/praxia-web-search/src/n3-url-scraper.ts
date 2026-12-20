// N3 — scraping d'URL fournie par l'utilisateur. Le niveau le plus risqué :
// l'utilisateur peut pointer vers n'importe quoi. On respecte robots.txt et
// on ne scrappe que des pages HTML (refuse PDF, images, etc.).
import { load } from "cheerio";

const USER_AGENT = "PraxiaBot/0.1 (+https://praxia.illith.com/bot)";

export interface ScrapedPage {
  url: string;
  title: string;
  text: string;
  fetchedAt: string;
}

export class ScrapeNotAllowedError extends Error {
  constructor(message: string) {
    super(`[praxia-web-search] ${message}`);
    this.name = "ScrapeNotAllowedError";
  }
}

/**
 * Vérifie robots.txt pour décider si on peut scraper `targetUrl`.
 * Retourne `true` si autorisé (ou si robots.txt absent/illisible).
 */
export async function isAllowedByRobots(targetUrl: string): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(targetUrl);
  } catch {
    return false;
  }
  const robotsUrl = `${url.protocol}//${url.host}/robots.txt`;
  let txt: string;
  try {
    const res = await fetch(robotsUrl, { headers: { "user-agent": USER_AGENT } });
    if (!res.ok) return true; // pas de robots.txt = autorisé par défaut
    txt = await res.text();
  } catch {
    return true;
  }
  return parseRobotsAllowed(txt, url.pathname);
}

/** Parse simplifié robots.txt — uniquement Disallow pour User-agent: *. */
export function parseRobotsAllowed(txt: string, path: string): boolean {
  const lines = txt.split(/\r?\n/).map((l) => l.trim());
  let inStar = false;
  const disallows: string[] = [];
  for (const line of lines) {
    if (line.length === 0 || line.startsWith("#")) continue;
    const [rawKey, ...rest] = line.split(":");
    if (!rawKey) continue;
    const key = rawKey.toLowerCase();
    const value = rest.join(":").trim();
    if (key === "user-agent") {
      inStar = value === "*";
    } else if (inStar && key === "disallow" && value.length > 0) {
      disallows.push(value);
    }
  }
  return !disallows.some((d) => path.startsWith(d));
}

/**
 * Scrape une page. Refuse si robots.txt disallow ou si le content-type
 * n'est pas du HTML.
 */
export async function scrapeUrl(url: string): Promise<ScrapedPage> {
  if (!(await isAllowedByRobots(url))) {
    throw new ScrapeNotAllowedError(`robots.txt disallows ${url}`);
  }
  const res = await fetch(url, { headers: { "user-agent": USER_AGENT } });
  if (!res.ok) {
    throw new ScrapeNotAllowedError(`HTTP ${res.status} on ${url}`);
  }
  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("text/html")) {
    throw new ScrapeNotAllowedError(`non-HTML content-type "${contentType}" on ${url}`);
  }
  const html = await res.text();
  const $ = load(html);
  // Supprime script/style/noscript pour ne garder que le texte utile.
  $("script, style, noscript").remove();
  const title = $("title").first().text().trim() || url;
  const text = $("body").text().replace(/\s+/g, " ").trim();
  return { url, title, text, fetchedAt: new Date().toISOString() };
}

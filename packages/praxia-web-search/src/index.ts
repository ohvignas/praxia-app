// Public API du module @praxia/web-search.

export { assertNoPii, checkPii } from "./final-guard.js";
export {
  CanLIIConnector,
  DEFAULT_LEGAL_CONNECTORS,
  EurLexConnector,
  LegifranceConnector,
  searchAllLegalSources,
  type LegalSourceConnector,
} from "./n1-legal-sources.js";
export { PerplexitySearch, type PerplexityOptions } from "./n2-perplexity.js";
export {
  DuckDuckGoSearch,
  parseDuckDuckGoHtml,
  type DuckDuckGoOptions,
} from "./n2b-duckduckgo.js";
export {
  ScrapeNotAllowedError,
  isAllowedByRobots,
  parseRobotsAllowed,
  scrapeUrl,
  type ScrapedPage,
} from "./n3-url-scraper.js";
export { sanitizePrompt, type SanitizeResult } from "./prompt-sanitizer.js";
export {
  WebSearchBlockedError,
  type PromptSanitizerLlm,
  type SearchHit,
  type SearchLevel,
  type SearchResult,
} from "./types.js";

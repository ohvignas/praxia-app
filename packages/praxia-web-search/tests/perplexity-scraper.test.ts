import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PerplexitySearch } from "../src/n2-perplexity.js";
import {
  ScrapeNotAllowedError,
  isAllowedByRobots,
  scrapeUrl,
} from "../src/n3-url-scraper.js";

type FetchFn = typeof globalThis.fetch;
const fetchMock = vi.fn<FetchFn>();
const realFetch = globalThis.fetch;

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("PerplexitySearch", () => {
  it("requires an API key", () => {
    expect(() => new PerplexitySearch({ apiKey: "" })).toThrow(/apiKey/);
  });

  it("POSTs the query and maps citations with fallbacks", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "ok" } }],
          citations: [
            { url: "https://legifrance.gouv.fr/a", snippet: "Article A" },
            { title: "Décision", url: "https://juricaf.org/b" },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const search = new PerplexitySearch({
      apiKey: "sk-test",
      model: "sonar-pro",
      searchDomainFilter: ["legifrance.gouv.fr"],
    });
    const hits = await search.search("secret professionnel");

    expect(hits).toEqual([
      {
        title: "https://legifrance.gouv.fr/a",
        url: "https://legifrance.gouv.fr/a",
        snippet: "Article A",
      },
      { title: "Décision", url: "https://juricaf.org/b", snippet: "" },
    ]);
    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({ authorization: "Bearer sk-test" });
    if (typeof init?.body !== "string") {
      throw new Error("Expected Perplexity body to be serialized JSON");
    }
    const body = JSON.parse(init.body) as {
      model: string;
      search_domain_filter: string[];
    };
    expect(body.model).toBe("sonar-pro");
    expect(body.search_domain_filter).toEqual(["legifrance.gouv.fr"]);
  });

  it("throws on non-2xx responses", async () => {
    fetchMock.mockResolvedValue(new Response("nope", { status: 503 }));

    await expect(
      new PerplexitySearch({ apiKey: "sk-test" }).search("x"),
    ).rejects.toThrow(/HTTP 503/);
  });
});

describe("isAllowedByRobots", () => {
  it("returns false for malformed target URLs", async () => {
    await expect(isAllowedByRobots("not a url")).resolves.toBe(false);
  });

  it("allows when robots.txt is missing or fetch fails", async () => {
    fetchMock.mockResolvedValueOnce(new Response("missing", { status: 404 }));
    await expect(isAllowedByRobots("https://example.com/a")).resolves.toBe(true);

    fetchMock.mockRejectedValueOnce(new Error("network"));
    await expect(isAllowedByRobots("https://example.com/a")).resolves.toBe(true);
  });
});

describe("scrapeUrl", () => {
  it("scrapes HTML text and removes script/style content", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response("User-agent: *\nDisallow: /private\n", { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          "<html><head><title>Page</title><style>.x{}</style></head><body>Hello <script>bad()</script> world</body></html>",
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        ),
      );

    const page = await scrapeUrl("https://example.com/public");

    expect(page.title).toBe("Page");
    expect(page.text).toBe("Hello world");
    expect(page.fetchedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("blocks robots disallow and non-HTML responses", async () => {
    fetchMock.mockResolvedValueOnce(new Response("User-agent: *\nDisallow: /\n", { status: 200 }));
    await expect(scrapeUrl("https://example.com/private")).rejects.toBeInstanceOf(
      ScrapeNotAllowedError,
    );

    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 404 }))
      .mockResolvedValueOnce(
        new Response("%PDF", {
          status: 200,
          headers: { "content-type": "application/pdf" },
        }),
      );
    await expect(scrapeUrl("https://example.com/file.pdf")).rejects.toThrow(/non-HTML/);
  });
});

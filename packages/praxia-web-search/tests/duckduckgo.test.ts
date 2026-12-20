import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DuckDuckGoSearch,
  parseDuckDuckGoHtml,
} from "../src/n2b-duckduckgo.js";

// Fixture = HTML RÉEL capturé depuis html.duckduckgo.com/html/ (q=bail commercial
// revision loyer, 2026-06-09) : 2 blocs `.result` (URL directe), réduits au strict
// nécessaire (titre + snippet) en conservant le markup d'origine.
const REAL_DDG_HTML = `
<div class="results">
  <div class="result results_links results_links_deep web-result ">
    <div class="links_main links_deep result__body">
      <h2 class="result__title">
        <a rel="nofollow" class="result__a" href="https://entreprendre.service-public.gouv.fr/vosdroits/F31925">Bail commercial : fixer et réviser le loyer - Service-Public.fr</a>
      </h2>
      <a class="result__snippet" href="https://entreprendre.service-public.gouv.fr/vosdroits/F31925"><b>Bail</b> <b>commercial</b> : fixer et réviser le <b>loyer</b>. En cours de <b>bail</b>, le <b>loyer</b> est révisé selon différents mécanismes.</a>
    </div>
  </div>
  <div class="result results_links results_links_deep web-result ">
    <div class="links_main links_deep result__body">
      <h2 class="result__title">
        <a rel="nofollow" class="result__a" href="https://www.legalplace.fr/guides/revision-loyer-commercial/">Révision du loyer commercial : les règles applicables - LegalPlace</a>
      </h2>
      <a class="result__snippet" href="https://www.legalplace.fr/guides/revision-loyer-commercial/">La <b>révision</b> du <b>loyer</b> <b>commercial</b> peut intervenir de 2 manières et sous certaines conditions.</a>
    </div>
  </div>
</div>`;

// Variante observée selon l'IP/région : href = lien de redirection DDG portant
// l'URL cible dans le paramètre `uddg` (URL-encodée).
const REDIRECT_DDG_HTML = `
<div class="result results_links results_links_deep web-result ">
  <h2 class="result__title">
    <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.legifrance.gouv.fr%2Fcodes%2Farticle_lc%2FLEGIARTI000006221787&amp;rut=abc">Code de commerce - Article L145-37</a>
  </h2>
  <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.legifrance.gouv.fr">Révision triennale du loyer du bail commercial.</a>
</div>`;

describe("parseDuckDuckGoHtml", () => {
  it("extracts title/url/snippet from real DDG HTML (direct hrefs)", () => {
    const hits = parseDuckDuckGoHtml(REAL_DDG_HTML);

    expect(hits.length).toBeGreaterThanOrEqual(1);
    const first = hits[0];
    if (!first) {
      throw new Error("Expected at least one DuckDuckGo hit");
    }
    expect(first.title).toBe(
      "Bail commercial : fixer et réviser le loyer - Service-Public.fr",
    );
    expect(first.url).toBe(
      "https://entreprendre.service-public.gouv.fr/vosdroits/F31925",
    );
    expect(first.url.startsWith("http")).toBe(true);
    expect(first.snippet).toContain("loyer");
    // Les balises <b> du markup sont retirées (texte brut).
    expect(first.snippet).not.toContain("<b>");
  });

  it("decodes the `uddg` redirect param into a direct URL", () => {
    const hits = parseDuckDuckGoHtml(REDIRECT_DDG_HTML);

    expect(hits).toHaveLength(1);
    const hit = hits[0];
    if (!hit) {
      throw new Error("Expected exactly one DuckDuckGo hit");
    }
    expect(hit.url).toBe(
      "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006221787",
    );
    expect(hit.title).toBe("Code de commerce - Article L145-37");
  });

  it("skips entries without a valid http(s) url", () => {
    const html = `
      <div class="result">
        <a class="result__a" href="javascript:void(0)">No URL</a>
        <div class="result__snippet">nope</div>
      </div>`;
    expect(parseDuckDuckGoHtml(html)).toEqual([]);
  });
});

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

describe("DuckDuckGoSearch", () => {
  it("POSTs the query as a form and parses the response", async () => {
    fetchMock.mockResolvedValue(
      new Response(REAL_DDG_HTML, {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );

    const hits = await new DuckDuckGoSearch().search("bail commercial");

    expect(hits.length).toBeGreaterThanOrEqual(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://html.duckduckgo.com/html/");
    expect(init?.method).toBe("POST");
    if (typeof init?.body !== "string") {
      throw new Error("Expected DuckDuckGo body to be a form string");
    }
    expect(init.body).toContain("q=bail+commercial");
  });

  it("slices to maxResults", async () => {
    fetchMock.mockResolvedValue(
      new Response(REAL_DDG_HTML, {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );

    const hits = await new DuckDuckGoSearch({ maxResults: 1 }).search("x");
    expect(hits).toHaveLength(1);
  });

  it("throws on non-2xx responses", async () => {
    fetchMock.mockResolvedValue(new Response("nope", { status: 503 }));

    await expect(new DuckDuckGoSearch().search("x")).rejects.toThrow(
      /HTTP 503/,
    );
  });
});

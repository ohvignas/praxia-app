import { describe, expect, it, vi } from "vitest";

import { fetchLegalApiHealth, legalApiHealthUrl, sanitizeLegalApiHealth } from "../electron/legal-api-health";

const NOW = () => new Date("2026-11-16T10:00:00.000Z");

const LIVE_BODY = {
  ok: true,
  service: "praxia-legal-api",
  release: "préversion",
  preview: true,
  phase: "ready",
  baseVersion: "dila-legi-20261108",
  source: {
    kind: "dila-legi",
    url: "https://echanges.dila.gouv.fr/OPENDATA/LEGI/x.tar.gz",
    sha256: "90c9",
    manifestVerified: false,
    docCount: 45529,
    builtAt: "2026-11-16T04:01:43.813Z",
    codes: ["LEGITEXT000006072050"],
  },
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("legalApiHealthUrl", () => {
  it("uses the default server", () => {
    expect(legalApiHealthUrl({})).toBe("https://legal-api.praxia.illith.com/health");
  });
  it("PRAXIA_LEGAL_API_URL: only the legal server host or loopback, never another host", () => {
    expect(legalApiHealthUrl({ PRAXIA_LEGAL_API_URL: "https://legal-api.praxia.illith.com/" })).toBe("https://legal-api.praxia.illith.com/health");
    expect(legalApiHealthUrl({ PRAXIA_LEGAL_API_URL: "https://legal.example.test/" })).toBeNull();
    // Ancien hôte : plus jamais sondé, même demandé par l'environnement.
    expect(legalApiHealthUrl({ PRAXIA_LEGAL_API_URL: "https://legal-api-exemple.fly.dev" })).toBeNull();
    expect(legalApiHealthUrl({ PRAXIA_LEGAL_API_URL: "https://legal-api.praxia.illith.com.evil.test" })).toBeNull();
    expect(legalApiHealthUrl({ PRAXIA_LEGAL_API_URL: "http://legal-api.praxia.illith.com" })).toBeNull();
    expect(legalApiHealthUrl({ PRAXIA_LEGAL_API_URL: "http://evil.example.test" })).toBeNull();
    expect(legalApiHealthUrl({ PRAXIA_LEGAL_API_URL: "https://legal.example.test/sub" })).toBeNull();
    expect(legalApiHealthUrl({ PRAXIA_LEGAL_API_URL: "pas une url" })).toBeNull();
  });
  it("allows plain http on loopback (local tests)", () => {
    expect(legalApiHealthUrl({ PRAXIA_LEGAL_API_URL: "http://127.0.0.1:8080" })).toBe("http://127.0.0.1:8080/health");
  });
  it("is null when the remote search is disabled", () => {
    expect(legalApiHealthUrl({ PRAXIA_LEGAL_API_DISABLED: "1" })).toBeNull();
  });
});

describe("sanitizeLegalApiHealth", () => {
  it("keeps phase, version, date, document count; never the source url or hash", () => {
    const h = sanitizeLegalApiHealth(LIVE_BODY);
    expect(h).toEqual({
      ok: true,
      phase: "ready",
      baseVersion: "dila-legi-20261108",
      builtAt: "2026-11-16T04:01:43.813Z",
      sourceKind: "dila-legi",
      docCount: 45529,
      sources: null,
    });
    expect(JSON.stringify(h)).not.toContain("echanges.dila");
  });

  it("keeps a well-formed sources list and drops malformed entries", () => {
    const h = sanitizeLegalApiHealth({
      ...LIVE_BODY,
      sources: [
        { id: "legi", lastUpdate: "2026-11-15", documents: 10, coveragePercent: 99.5 },
        { id: "BAD ID", lastUpdate: "2026-11-15", documents: 1, coveragePercent: 1 },
        { id: "kali", lastUpdate: 42, documents: "x", coveragePercent: 300, served: "yes" },
        { id: "jade", lastUpdate: null, documents: null, coveragePercent: null, served: false },
        { id: "bofip", lastUpdate: null, documents: null, coveragePercent: null, served: true },
      ],
    });
    expect(h?.sources).toEqual([
      { id: "legi", lastUpdate: "2026-11-15", documents: 10, coveragePercent: 99.5, served: null },
      { id: "kali", lastUpdate: null, documents: null, coveragePercent: null, served: null },
      { id: "jade", lastUpdate: null, documents: null, coveragePercent: null, served: false },
      { id: "bofip", lastUpdate: null, documents: null, coveragePercent: null, served: true },
    ]);
  });

  it("maps an unknown phase to unknown and rejects non-objects", () => {
    expect(sanitizeLegalApiHealth({ ...LIVE_BODY, phase: "weird" })?.phase).toBe("unknown");
    expect(sanitizeLegalApiHealth(null)).toBeNull();
    expect(sanitizeLegalApiHealth([1])).toBeNull();
  });
});

describe("fetchLegalApiHealth", () => {
  const url = "https://legal-api.praxia.illith.com/health";

  it("ok: returns the sanitized health and sends no credentials", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(LIVE_BODY));
    const r = await fetchLegalApiHealth({ url, fetchImpl, now: NOW });
    expect(r).toMatchObject({ kind: "ok", checkedAt: "2026-11-16T10:00:00.000Z", health: { phase: "ready" } });
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.stringify(init.headers ?? {})).not.toMatch(/authorization/i);
  });

  it("ok: response time measured by the app, in whole milliseconds", async () => {
    const ticks = [1_000, 1_042.6];
    const clock = () => ticks.shift() ?? 9_999;
    const r = await fetchLegalApiHealth({ url, fetchImpl: async () => jsonResponse(LIVE_BODY), now: NOW, clock });
    expect(r).toMatchObject({ kind: "ok", latencyMs: 43 });
  });

  it("offline: network failure or timeout", async () => {
    const failing = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await fetchLegalApiHealth({ url, fetchImpl: failing, now: NOW })).toEqual({ kind: "offline", checkedAt: "2026-11-16T10:00:00.000Z" });
    const hanging = vi.fn(
      (_u: string, init?: RequestInit) =>
        new Promise<Response>((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
    );
    expect((await fetchLegalApiHealth({ url, fetchImpl: hanging, timeoutMs: 10, now: NOW })).kind).toBe("offline");
  });

  it("offline: headers arrive but the body hangs past the timeout", async () => {
    const stalled = vi.fn(async (_u: string, init?: RequestInit) => {
      const body = new ReadableStream({
        start(c) {
          init?.signal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
        },
      });
      return new Response(body, { status: 200 });
    });
    expect((await fetchLegalApiHealth({ url, fetchImpl: stalled, timeoutMs: 10, now: NOW })).kind).toBe("offline");
  });

  it("error: HTTP failure or invalid body", async () => {
    expect(await fetchLegalApiHealth({ url, fetchImpl: async () => jsonResponse({}, 502), now: NOW })).toEqual({
      kind: "error",
      reason: "http",
      checkedAt: "2026-11-16T10:00:00.000Z",
    });
    expect(
      await fetchLegalApiHealth({ url, fetchImpl: async () => new Response("<html>", { status: 200 }), now: NOW }),
    ).toMatchObject({ kind: "error", reason: "invalid_response" });
  });

  it("disabled: no url means no request", async () => {
    const fetchImpl = vi.fn();
    expect(await fetchLegalApiHealth({ url: null, fetchImpl, now: NOW })).toMatchObject({ kind: "error", reason: "disabled" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

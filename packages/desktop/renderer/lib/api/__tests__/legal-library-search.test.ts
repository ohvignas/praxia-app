import { describe, it, expect, vi, afterEach } from "vitest";
import { searchLegalLibrary } from "../legal-library";

function mockFetchOnce(): ReturnType<typeof vi.fn> {
  const fn = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ data: [] }),
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

function requestedUrl(fn: ReturnType<typeof vi.fn>): URL {
  const arg = fn.mock.calls[0]![0] as string | URL;
  return new URL(typeof arg === "string" ? arg : arg.toString());
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("searchLegalLibrary filter plumbing", () => {
  it("sends no filter params when none are provided", async () => {
    const fn = mockFetchOnce();
    await searchLegalLibrary("FR", "vente", 30);
    const url = requestedUrl(fn);
    expect(url.pathname).toBe("/v1/legal-library/FR/search");
    expect(url.searchParams.get("q")).toBe("vente");
    expect(url.searchParams.get("limit")).toBe("30");
    expect(url.searchParams.getAll("source_kind")).toEqual([]);
  });

  it("repeats source_kind for each selected facet", async () => {
    const fn = mockFetchOnce();
    await searchLegalLibrary("FR", "vente", 30, { sourceKinds: ["statute", "case_law"] });
    const url = requestedUrl(fn);
    expect(url.searchParams.getAll("source_kind")).toEqual(["statute", "case_law"]);
  });

  it("passes codeTitle and date filters as snake_case params", async () => {
    const fn = mockFetchOnce();
    await searchLegalLibrary("FR", "vente", 30, {
      codeTitle: "Code civil",
      fromDate: "2020-01-01",
      toDate: "2024-12-31",
    });
    const url = requestedUrl(fn);
    expect(url.searchParams.get("code_title")).toBe("Code civil");
    expect(url.searchParams.get("from_date")).toBe("2020-01-01");
    expect(url.searchParams.get("to_date")).toBe("2024-12-31");
  });
});

import { describe, expect, it } from "vitest";
import {
  ApiErrorV1,
  DEFAULT_LIMITS,
  GetRequestV1,
  LIMITS,
  LegalApiEndpointConfigSchema,
  LegalApiLimitsSchema,
  SearchRequestV1,
  buildV1Schemas,
} from "../src/index.js";

const ok = { jurisdiction: "FR", query: "responsabilité" };
const ids = (n: number) => Array.from({ length: n }, (_, i) => ({ scheme: "legiarti", value: `LEGIARTI${String(i).padStart(12, "0")}` }));

describe("contrat v1", () => {
  it("rejects an unknown field in a search request", () => {
    expect(SearchRequestV1.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });
  it("rejects a filter by magistrate", () => {
    expect(SearchRequestV1.safeParse({ ...ok, filters: { magistrate: "X" } }).success).toBe(false);
  });
  it("rejects a query over 500 characters", () => {
    expect(SearchRequestV1.safeParse({ ...ok, query: "a".repeat(501) }).success).toBe(false);
    expect(SearchRequestV1.safeParse({ ...ok, query: "a".repeat(500) }).success).toBe(true);
  });
  it("defaults k to 8 and detail to d1", () => {
    const r = SearchRequestV1.parse(ok);
    expect(r.k).toBe(8);
    expect(r.detail).toBe("d1");
  });
  it("rejects a jurisdiction other than FR", () => {
    expect(SearchRequestV1.safeParse({ ...ok, jurisdiction: "BE" }).success).toBe(false);
  });
  it("rejects more than 20 ids in get", () => {
    expect(GetRequestV1.safeParse({ jurisdiction: "FR", ids: ids(21) }).success).toBe(false);
    expect(GetRequestV1.safeParse({ jurisdiction: "FR", ids: ids(20) }).success).toBe(true);
  });
  it("an error body carries only a code", () => {
    expect(ApiErrorV1.safeParse({ error: "rate_limited" }).success).toBe(true);
    expect(ApiErrorV1.safeParse({ error: "rate_limited", message: "x" }).success).toBe(false);
  });
});

describe("limites configurables", () => {
  it("exposes LIMITS as alias of DEFAULT_LIMITS with the rate and timeout defaults", () => {
    expect(LIMITS).toBe(DEFAULT_LIMITS);
    expect(DEFAULT_LIMITS).toMatchObject({ ratePerMinute: 30, ratePerDay: 1000, serverTimeoutMs: 10_000 });
  });
  it("defaults every limit when none is given", () => {
    expect(LegalApiLimitsSchema.parse({})).toEqual(DEFAULT_LIMITS);
  });
  it("rejects an override above the default", () => {
    expect(LegalApiLimitsSchema.safeParse({ kMax: DEFAULT_LIMITS.kMax + 1 }).success).toBe(false);
  });
  it("accepts a lower override and the built schema enforces it", () => {
    const limits = LegalApiLimitsSchema.parse({ kMax: 5, queryChars: 100, getIdsMax: 2 });
    const { SearchRequestV1: S, GetRequestV1: G } = buildV1Schemas(limits);
    expect(S.safeParse({ ...ok, k: 6 }).success).toBe(false);
    expect(S.safeParse({ ...ok, k: 5 }).success).toBe(true);
    expect(S.safeParse({ ...ok, query: "a".repeat(101) }).success).toBe(false);
    expect(G.safeParse({ jurisdiction: "FR", ids: ids(3) }).success).toBe(false);
    expect(G.safeParse({ jurisdiction: "FR", ids: ids(2) }).success).toBe(true);
  });
  it("rejects zero, negative and unknown limits", () => {
    expect(LegalApiLimitsSchema.safeParse({ kMax: 0 }).success).toBe(false);
    expect(LegalApiLimitsSchema.safeParse({ kMax: -1 }).success).toBe(false);
    expect(LegalApiLimitsSchema.safeParse({ nope: 1 }).success).toBe(false);
  });
});

describe("endpoint config", () => {
  it("accepts an https origin", () => {
    expect(LegalApiEndpointConfigSchema.safeParse({ baseUrl: "https://legal.example.org" }).success).toBe(true);
    expect(LegalApiEndpointConfigSchema.safeParse({ baseUrl: "https://legal.example.org/" }).success).toBe(true);
  });
  it("rejects http:, a path, a query, a hash and extra fields", () => {
    for (const baseUrl of [
      "http://legal.example.org",
      "https://legal.example.org/api",
      "https://legal.example.org/?a=1",
      "https://legal.example.org/#x",
    ]) {
      expect(LegalApiEndpointConfigSchema.safeParse({ baseUrl }).success).toBe(false);
    }
    expect(LegalApiEndpointConfigSchema.safeParse({ baseUrl: "https://a.org", region: "x" }).success).toBe(false);
  });
});

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIMITS,
  DocumentV1,
  IsoDate,
  LegalApiEndpointConfigSchema,
  LegalApiKeyringSchema,
  LegalApiLimitsEnvSchema,
  LegalApiTokenConfigEnvSchema,
  LegalApiTokenPayload,
  LinksRequestV1,
  SearchHitV1,
  SearchRequestV1,
  ServerSearchFiltersSchema,
  buildV1Schemas,
  errorCodeOf,
  isOfficialIdent,
  legalSubjectOf,
  parseV1,
  signLegalApiToken,
  verifyLegalApiToken,
} from "../src/index.js";

const links = (id: string) => LinksRequestV1.safeParse({ jurisdiction: "FR", id });

describe("C1 : clés réelles du producteur", () => {
  it("accepts the real key formats", () => {
    for (const id of [
      "legi:LEGIARTI000006900848",
      "legi:LEGITEXT000006072050/L1234-5",
      "legi:LEGITEXT000006070721/L121-1",
      "legi:LEGITEXT000006072050/R4141-1",
      "kali:KALIARTI000005843747",
      "constit:CONSTEXT000017665001",
      "jade:CETATEXT000008123456",
      "judilibre:5fca1a0e9d1c8b0012345678",
      "ecli:ECLI:FR:CCASS:2020:C100123",
      "legi:work-1",
      "legi:w1",
      "legi:n3",
      "legiarti:LEGIARTI000006900848",
    ]) expect(links(id).success, id).toBe(true);
  });
  it("refuses names, sentences and digit-less tails", () => {
    for (const id of [
      "Jean Dupont",
      "quelle est la loi applicable à mon contrat",
      "legi:Dupont",
      "Dupont c/ Martin",
      "legi:Jean Dupont 1",
      "Legi:LEGIARTI000006900848",
      "1legi:LEGIARTI000006900848",
      "legi:",
      "legi:LEGIARTI000006900848@2015-01-01",
      "legi:é1",
      "a:1",
      "x".repeat(24) + "1:1",
      "legi:" + "1".repeat(171),
    ]) expect(links(id).success, id).toBe(false);
  });
  it("search hit carries officialIds", () => {
    const hit = {
      id: "legi:LEGIARTI000006900848",
      workId: "legi:LEGITEXT000006070721/L121-1",
      citation: "c",
      title: "t",
      snippet: "s",
      url: "https://x.org/a",
      articleNumber: null,
      state: "vigueur",
      notice: null,
      matchedBy: ["bm25"],
      officialIds: [{ scheme: "legiarti", value: "LEGIARTI000006900848" }],
    };
    expect(SearchHitV1.safeParse(hit).success).toBe(true);
    expect(SearchHitV1.safeParse({ ...hit, officialIds: Array(21).fill(hit.officialIds[0]) }).success).toBe(false);
    expect(SearchHitV1.safeParse({ ...hit, officialIds: [{ scheme: "legiarti", value: "x".repeat(201) }] }).success).toBe(false);
    expect(SearchHitV1.safeParse({ ...hit, officialIds: undefined }).success).toBe(false);
  });
});

describe("I2 : k par défaut", () => {
  it("default k follows kMax below 8", () => {
    const { SearchRequestV1: S } = buildV1Schemas({ kMax: 5 });
    expect(S.parse({ jurisdiction: "FR", query: "x" }).k).toBe(5);
    expect(SearchRequestV1.parse({ jurisdiction: "FR", query: "x" }).k).toBe(8);
  });
  it("buildV1Schemas accepts a partial (input) config and linksMax", () => {
    const { LinksRequestV1: L } = buildV1Schemas({ linksMax: 10 });
    expect(L.safeParse({ jurisdiction: "FR", id: "legi:A1", limit: 11 }).success).toBe(false);
    expect(L.parse({ jurisdiction: "FR", id: "legi:A1" }).limit).toBe(10);
    expect(() => buildV1Schemas({ linksMax: 51 })).toThrow();
    expect(DEFAULT_LIMITS.linksMax).toBe(50);
  });
});

describe("I3 : noms qui passaient", () => {
  it("ECLI tail needs a digit", () => {
    expect(isOfficialIdent("ecli", "ECLI:FR:CCASS:2020:DUPONT")).toBe(false);
    expect(isOfficialIdent("ecli", "ECLI:FR:CCASS:2020:C100123")).toBe(true);
  });
  it("ELI needs /eli/<type>/<year>/", () => {
    expect(isOfficialIdent("eli", "https://www.legifrance.gouv.fr/eli/jean.dupont")).toBe(false);
    expect(isOfficialIdent("eli", "https://www.legifrance.gouv.fr/eli/loi/2020/3/12/JUSX2000000L/jo/texte")).toBe(true);
  });
});

describe("I4 : trousseau et config env", () => {
  const k1 = randomBytes(32).toString("base64url");
  const k2 = randomBytes(40).toString("base64url");
  it("parses a keyring, first kid is current", () => {
    const r = LegalApiKeyringSchema.parse(`kid1:${k1},kid2:${k2}`);
    expect(r.currentKid).toBe("kid1");
    expect([...r.keys.keys()]).toEqual(["kid1", "kid2"]);
    expect(r.keys.get("kid1")?.length).toBe(32);
  });
  it("works with sign and verify", () => {
    const r = LegalApiKeyringSchema.parse(`kid1:${k1}`);
    const sub = legalSubjectOf("lic", randomBytes(32));
    const t = signLegalApiToken({ sub, iat: 1000, exp: 1600, plan: "pro" }, { kid: r.currentKid, key: r.keys.get(r.currentKid)! });
    expect(verifyLegalApiToken(t, r.keys, 1100).ok).toBe(true);
  });
  it("rejects bad keyrings without echoing key material", () => {
    const short = randomBytes(31).toString("base64url");
    for (const bad of [
      "",
      `kid1:${short}`,
      `kid1:${k1},kid1:${k2}`,
      `k.d:${k1}`,
      `kid1:${k1}=`,
      `kid1:${k1}+`,
      `:${k1}`,
      "kid1",
      `kid1:${k1},`,
      "kid1:!!!",
      `kid1:${k1}:x`,
    ]) {
      const r = LegalApiKeyringSchema.safeParse(bad);
      expect(r.success, bad).toBe(false);
      if (!r.success) {
        const text = JSON.stringify(r.error.issues);
        expect(text).not.toContain(k1);
        expect(text).not.toContain(short);
      }
    }
    expect(LegalApiKeyringSchema.safeParse(42).success).toBe(false);
  });
  it("limits env coerces numeric strings, rejects the rest", () => {
    expect(LegalApiLimitsEnvSchema.parse({ kMax: "5", ratePerDay: "100" }).kMax).toBe(5);
    expect(LegalApiLimitsEnvSchema.parse({}).kMax).toBe(DEFAULT_LIMITS.kMax);
    for (const v of ["abc", "", " ", "5x", "-1", "0", "1.5", "999999999", "1e2"]) {
      expect(LegalApiLimitsEnvSchema.safeParse({ kMax: v }).success, v).toBe(false);
    }
    expect(LegalApiLimitsEnvSchema.safeParse({ nope: "1" }).success).toBe(false);
  });
  it("token config env coerces with same bounds", () => {
    expect(LegalApiTokenConfigEnvSchema.parse({ ttlSec: "600", skewSec: "30" })).toEqual({ ttlSec: 600, skewSec: 30 });
    expect(LegalApiTokenConfigEnvSchema.parse({})).toEqual({ ttlSec: 900, skewSec: 60 });
    for (const bad of [{ ttlSec: "901" }, { ttlSec: "x" }, { skewSec: "301" }, { skewSec: "" }, { ttlSec: "59" }]) {
      expect(LegalApiTokenConfigEnvSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("I5 : baseUrl", () => {
  const ok = (baseUrl: string) => LegalApiEndpointConfigSchema.safeParse({ baseUrl }).success;
  it("refuses userinfo", () => {
    expect(ok("https://user:pw@legal.example.org")).toBe(false);
    expect(ok("https://user@legal.example.org")).toBe(false);
  });
  it("http only on loopback", () => {
    expect(ok("http://127.0.0.1:8080")).toBe(true);
    expect(ok("http://localhost:3000")).toBe(true);
    expect(ok("http://[::1]:3000")).toBe(true);
    expect(ok("http://legal.example.org")).toBe(false);
    expect(ok("http://127.0.0.1.evil.org")).toBe(false);
    expect(ok("http://u@localhost")).toBe(false);
    expect(ok("https://legal.example.org")).toBe(true);
  });
});

describe("minors", () => {
  it("IsoDate is a real calendar date", () => {
    for (const d of ["2020-02-30", "2020-99-99", "2021-02-29", "2020-00-10", "2020-01-00", "2020-13-01"]) {
      expect(IsoDate.safeParse(d).success, d).toBe(false);
    }
    for (const d of ["2020-02-29", "2021-12-31"]) expect(IsoDate.safeParse(d).success, d).toBe(true);
  });
  it("document validity dates are IsoDate", () => {
    const doc = {
      id: "a1",
      workId: "b1",
      citation: "c",
      title: "t",
      url: "https://x.org/a",
      articleNumber: null,
      state: "vigueur",
      notice: null,
      docType: "article",
      validFrom: "2020-01-01",
      validTo: null,
      officialIds: [],
      zone: "all",
      text: "x",
      truncated: false,
    };
    expect(DocumentV1.safeParse(doc).success).toBe(true);
    expect(DocumentV1.safeParse({ ...doc, validFrom: "n'importe quoi" }).success).toBe(false);
    expect(DocumentV1.safeParse({ ...doc, validTo: "2020-02-30" }).success).toBe(false);
  });
  it("errorCodeOf maps the jurisdiction path", () => {
    expect(errorCodeOf([{ code: "invalid_literal", path: ["jurisdiction"] }])).toBe("unsupported_jurisdiction");
    expect(errorCodeOf([{ code: "x", path: ["query"] }])).toBe("invalid_request");
    expect(errorCodeOf([])).toBe("invalid_request");
    const r = parseV1(SearchRequestV1, { jurisdiction: "BE", query: "x" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toEqual({ error: "unsupported_jurisdiction" });
    const r2 = parseV1(SearchRequestV1, { jurisdiction: "FR", query: "" });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.error).toEqual({ error: "invalid_request" });
  });
  it("filter strings and arrays are bounded", () => {
    expect(ServerSearchFiltersSchema.safeParse({ blocks: ["a".repeat(201)] }).success).toBe(false);
    expect(ServerSearchFiltersSchema.safeParse({ jurisdictions: ["a".repeat(201)] }).success).toBe(false);
    expect(ServerSearchFiltersSchema.safeParse({ blocks: Array(51).fill("a") }).success).toBe(false);
    expect(ServerSearchFiltersSchema.safeParse({ jurisdictions: Array(51).fill("a") }).success).toBe(false);
    expect(ServerSearchFiltersSchema.safeParse({ docTypes: Array(51).fill("article") }).success).toBe(false);
    expect(ServerSearchFiltersSchema.safeParse({ blocks: Array(50).fill("a") }).success).toBe(true);
  });
  it("token payload iat/exp are safe non-negative integers", () => {
    const base = { aud: "legal-api", sub: legalSubjectOf("l", randomBytes(32)), plan: "pro" };
    expect(LegalApiTokenPayload.safeParse({ ...base, iat: -1, exp: 5 }).success).toBe(false);
    expect(LegalApiTokenPayload.safeParse({ ...base, iat: 1, exp: Number.MAX_SAFE_INTEGER + 2 }).success).toBe(false);
    expect(LegalApiTokenPayload.safeParse({ ...base, iat: 1, exp: 5 }).success).toBe(true);
  });
});

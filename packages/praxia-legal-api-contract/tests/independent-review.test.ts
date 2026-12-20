import { createHmac, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  DocumentV1,
  GetRequestV1,
  GetResponseV1,
  LegalApiLogRecordV1,
  LinksResponseV1,
  SearchHitV1,
  SearchRequestV1,
  buildLogRecord,
  signLegalApiToken,
  verifyLegalApiToken,
  type LogRequestInput,
} from "../src/index.js";

const hit = {
  id: "legiarti:LEGIARTI000006900848",
  workId: "legiarti:LEGIARTI000006900848",
  citation: "C. civ., art. 1240",
  title: "Code civil",
  snippet: "Tout fait quelconque de l'homme…",
  url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006900848",
  articleNumber: "1240",
  state: "vigueur",
  notice: null,
  matchedBy: ["citation"],
  officialIds: [],
};
const doc = {
  id: hit.id,
  workId: hit.workId,
  citation: hit.citation,
  title: hit.title,
  url: hit.url,
  articleNumber: "1240",
  state: "vigueur",
  notice: null,
  docType: "article",
  validFrom: "2016-10-01",
  validTo: null,
  officialIds: [],
  zone: "all",
  text: "Tout fait quelconque de l'homme…",
  truncated: false,
};

describe("relecture indépendante : liens https seuls", () => {
  it("fixtures are valid", () => {
    expect(SearchHitV1.safeParse(hit).success).toBe(true);
    expect(DocumentV1.safeParse(doc).success).toBe(true);
  });
  it.each(["javascript:alert(1)", "file:///etc/passwd", "http://www.legifrance.gouv.fr/x", "data:text/html,x"])(
    "refuses url %s",
    (url) => {
      expect(SearchHitV1.safeParse({ ...hit, url }).success).toBe(false);
      expect(DocumentV1.safeParse({ ...doc, url }).success).toBe(false);
    },
  );
});

describe("relecture indépendante : bornes des requêtes et réponses", () => {
  it("refuses an empty or whitespace-only query", () => {
    for (const query of ["", "   ", "\t\n "]) {
      expect(SearchRequestV1.safeParse({ jurisdiction: "FR", query }).success).toBe(false);
    }
    expect(SearchRequestV1.safeParse({ jurisdiction: "FR", query: " responsabilité " }).success).toBe(true);
  });
  it("bounds IdentRef.value, raw and notFound to 200 chars", () => {
    const long = "1".repeat(201);
    expect(DocumentV1.safeParse({ ...doc, officialIds: [{ scheme: "idcc", value: long }] }).success).toBe(false);
    expect(GetResponseV1.safeParse({ baseVersion: "v1", documents: [], notFound: [long] }).success).toBe(false);
    expect(GetResponseV1.safeParse({ baseVersion: "v1", documents: [], notFound: ["x".repeat(200)] }).success).toBe(true);
    const link = (target: unknown) => ({
      baseVersion: "v1",
      id: hit.id,
      links: [{ type: "cite", target, citation: null, origin: "producer", confidence: 1 }],
    });
    expect(LinksResponseV1.safeParse(link({ raw: "x".repeat(200) })).success).toBe(true);
    expect(LinksResponseV1.safeParse(link({ raw: long })).success).toBe(false);
    expect(LinksResponseV1.safeParse(link({ scheme: "idcc", value: long })).success).toBe(false);
    expect(GetRequestV1.safeParse({ jurisdiction: "FR", ids: [{ scheme: "idcc", value: "1486" }] }).success).toBe(true);
  });
});

const SUB = "abcdefghijklmnopqrstuv";
const base: LogRequestInput = {
  route: "search",
  status: 200,
  durationMs: 12,
  queryText: "responsabilité",
  resultCount: 3,
  baseVersion: "2026.11.15",
  errorCode: null,
};
const record = {
  route: "search",
  status: 200,
  durationMs: 12,
  querySha256: null,
  licenseIdHash: null,
  resultCount: 3,
  baseVersion: null,
  errorCode: null,
};

describe("relecture indépendante : journal", () => {
  it("refuses a license sub that is not a token subject", () => {
    const k = randomBytes(32);
    for (const sub of ["", "jean.dupont@example.test", "abc", "a".repeat(23), "abcdefghijklmnopqrstu!"]) {
      let message = "";
      expect(() => {
        try {
          buildLogRecord(base, { sub }, k);
        } catch (e) {
          message = (e as Error).message;
          throw e;
        }
      }).toThrow();
      if (sub) expect(message).not.toContain(sub);
    }
    expect(() => buildLogRecord(base, { sub: SUB }, k)).not.toThrow();
  });
  it("errorCode requires status >= 400", () => {
    expect(LegalApiLogRecordV1.safeParse({ ...record, errorCode: "invalid_request" }).success).toBe(false);
    expect(LegalApiLogRecordV1.safeParse({ ...record, status: 399, errorCode: "invalid_request" }).success).toBe(false);
    expect(LegalApiLogRecordV1.safeParse({ ...record, status: 400, errorCode: "invalid_request" }).success).toBe(true);
    expect(LegalApiLogRecordV1.safeParse({ ...record, status: 500, errorCode: null }).success).toBe(true);
    expect(() => buildLogRecord({ ...base, errorCode: "invalid_request" }, null, randomBytes(32))).toThrow();
  });
  it("q and l digests differ on the same text with the same key", () => {
    const k = randomBytes(32);
    const r = buildLogRecord({ ...base, queryText: SUB }, { sub: SUB }, k);
    const q = createHmac("sha256", k).update("q\0" + SUB).digest();
    const l = createHmac("sha256", k).update("l\0" + SUB).digest();
    expect(q.equals(l)).toBe(false);
    expect(r.querySha256).toBe(q.toString("hex"));
    expect(r.licenseIdHash).toBe(l.toString("base64url").slice(0, 22));
    expect(r.licenseIdHash).not.toBe(q.toString("base64url").slice(0, 22));
  });
});

describe("relecture indépendante : jeton", () => {
  const key = randomBytes(32);
  const keys = new Map([["k1", key]]);
  const NOW = 1_800_000_000;
  const forge = (p: unknown) => {
    const head = `pla1.k1.${Buffer.from(JSON.stringify(p)).toString("base64url")}`;
    return `${head}.${createHmac("sha256", key).update(head).digest("base64url")}`;
  };
  it("exp <= iat is malformed, not ttl_too_long", () => {
    for (const exp of [NOW, NOW - 1]) {
      const t = forge({ aud: "legal-api", sub: SUB, iat: NOW, exp, plan: "pro" });
      expect(verifyLegalApiToken(t, keys, NOW)).toEqual({ ok: false, reason: "malformed" });
    }
  });
  it("sign and verify require maxTtlSec >= 60 (aligned with LegalApiTokenConfigSchema)", () => {
    const p = { sub: SUB, iat: NOW, exp: NOW + 30, plan: "pro" };
    expect(() => signLegalApiToken(p, { kid: "k1", key }, 59)).toThrow();
    expect(() => signLegalApiToken({ ...p, exp: NOW + 60 }, { kid: "k1", key }, 60)).not.toThrow();
    const t = signLegalApiToken({ ...p, exp: NOW + 60 }, { kid: "k1", key });
    expect(() => verifyLegalApiToken(t, keys, NOW, 60, 59)).toThrow();
    expect(verifyLegalApiToken(t, keys, NOW, 60, 60).ok).toBe(true);
  });
});

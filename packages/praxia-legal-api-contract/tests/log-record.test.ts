import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { LegalApiLogRecordV1, buildLogRecord, parseV1, SearchRequestV1, type LogRequestInput } from "../src/index.js";

const key = () => randomBytes(32);
const SUB = "abcdefghijklmnopqrstuv";
const base: LogRequestInput = {
  route: "search",
  status: 200,
  durationMs: 12,
  queryText: "Dupont c/ Martin",
  resultCount: 3,
  baseVersion: "2026-11-01",
  errorCode: null,
};
const validRecord = {
  route: "search",
  status: 200,
  durationMs: 12,
  querySha256: "a".repeat(64),
  licenseIdHash: "A".repeat(22),
  resultCount: 3,
  baseVersion: "2026-11-01",
  errorCode: null,
};

describe("LegalApiLogRecordV1 : par construction", () => {
  it("accepts a valid record", () => {
    expect(LegalApiLogRecordV1.safeParse(validRecord).success).toBe(true);
  });
  it.each(["query", "queryText", "email", "name", "licenseId", "licenseKey", "body"])("refuses extra key %s", (k) => {
    expect(LegalApiLogRecordV1.safeParse({ ...validRecord, [k]: "x" }).success).toBe(false);
  });
  it("refuses a plain-text querySha256", () => {
    expect(LegalApiLogRecordV1.safeParse({ ...validRecord, querySha256: "Dupont c/ Martin" }).success).toBe(false);
  });
  it("refuses an email as licenseIdHash", () => {
    expect(LegalApiLogRecordV1.safeParse({ ...validRecord, licenseIdHash: "jean@example.test" }).success).toBe(false);
  });
  it("refuses a baseVersion with a space", () => {
    expect(LegalApiLogRecordV1.safeParse({ ...validRecord, baseVersion: "v 1" }).success).toBe(false);
  });
  it("refuses an unknown errorCode and route", () => {
    expect(LegalApiLogRecordV1.safeParse({ ...validRecord, errorCode: "Jean Dupont" }).success).toBe(false);
    expect(LegalApiLogRecordV1.safeParse({ ...validRecord, route: "admin" }).success).toBe(false);
  });
});

describe("buildLogRecord", () => {
  it("produces a schema-valid record", () => {
    const r = buildLogRecord(base, { sub: SUB }, key());
    expect(LegalApiLogRecordV1.safeParse(r).success).toBe(true);
    expect(r.route).toBe("search");
    expect(r.status).toBe(200);
    expect(r.resultCount).toBe(3);
  });
  it("null query and null license give null hashes", () => {
    const r = buildLogRecord({ ...base, route: "status", queryText: null }, null, key());
    expect(r.querySha256).toBeNull();
    expect(r.licenseIdHash).toBeNull();
  });
  it("never leaks marker, email or sub (random draws, several routes)", () => {
    const routes = ["search", "get", "links", "status", "healthz"] as const;
    for (let i = 0; i < 60; i++) {
      const marker = `${randomUUID()} texte`;
      const email = `${randomUUID().slice(0, 8)}@example.test`;
      const sub = randomBytes(16).toString("base64url").slice(0, 22);
      const route = routes[i % routes.length]!;
      const queryText = i % 2 === 0 ? marker : `${marker} ${email}`;
      const out = JSON.stringify(buildLogRecord({ ...base, route, queryText }, { sub }, key()));
      expect(out).not.toContain(marker);
      expect(out).not.toContain(marker.slice(0, 36));
      expect(out).not.toContain(email);
      expect(out).not.toContain(sub);
    }
  });
  it("is deterministic per key, differs by key and by query", () => {
    const k = key();
    const a = buildLogRecord(base, { sub: SUB }, k);
    const b = buildLogRecord(base, { sub: SUB }, k);
    expect(a).toEqual(b);
    const c = buildLogRecord(base, { sub: SUB }, key());
    expect(c.querySha256).not.toBe(a.querySha256);
    expect(c.licenseIdHash).not.toBe(a.licenseIdHash);
    const d = buildLogRecord({ ...base, queryText: "autre" }, { sub: SUB }, k);
    expect(d.querySha256).not.toBe(a.querySha256);
  });
  it("query and license hashes are domain-separated", () => {
    const k = key();
    const r = buildLogRecord({ ...base, queryText: SUB }, { sub: SUB }, k);
    const q = createHmac("sha256", k).update("q\0" + SUB).digest();
    const l = createHmac("sha256", k).update("l\0" + SUB).digest();
    expect(r.querySha256).toBe(q.toString("hex"));
    expect(r.licenseIdHash).toBe(l.toString("base64url").slice(0, 22));
    // Même texte, même clé : seul le domaine diffère, les deux empreintes doivent différer.
    expect(q.equals(l)).toBe(false);
  });
  it("known answer : format locked across versions", () => {
    const r = buildLogRecord(base, { sub: SUB }, Buffer.alloc(32, 1));
    expect(r.querySha256).toBe("263bea1f172bcaf1586eda3ed7bb8416edfdc86f341bfa53dd001b9ef4af3852");
    expect(r.licenseIdHash).toBe("SKhmOUhjpKxhcKm154GyZQ");
  });
  it("durationMs is rounded and clamped, status stays strict", () => {
    expect(buildLogRecord({ ...base, durationMs: 12.7 }, null, key()).durationMs).toBe(13);
    expect(buildLogRecord({ ...base, durationMs: 1e9 }, null, key()).durationMs).toBe(600_000);
    expect(buildLogRecord({ ...base, durationMs: -5 }, null, key()).durationMs).toBe(0);
    expect(() => buildLogRecord({ ...base, status: 200.5 }, null, key())).toThrow();
  });
  it("rejects a short logKey without echoing input", () => {
    const secret = "Dupont-secret-marker";
    let msg = "";
    try {
      buildLogRecord({ ...base, queryText: secret }, { sub: secret }, randomBytes(31));
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).not.toBe("");
    expect(msg).not.toContain(secret);
  });
  it("invalid output (bad status) throws without echo", () => {
    let msg = "";
    try {
      buildLogRecord({ ...base, status: 999, baseVersion: "Dupont c/ Martin" }, null, key());
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).not.toBe("");
    expect(msg).not.toContain("Dupont");
  });
  it("does not spread the input", () => {
    const input = { ...base, extra: "Dupont" } as LogRequestInput;
    const r = buildLogRecord(input, null, key());
    expect(Object.keys(r).sort()).toEqual(Object.keys(validRecord).sort());
  });
});

describe("errorCodeOf : jurisdiction", () => {
  it("wrong literal gives unsupported_jurisdiction", () => {
    const r = parseV1(SearchRequestV1, { jurisdiction: "BE", query: "x" });
    expect(!r.ok && r.error.error).toBe("unsupported_jurisdiction");
  });
  it("missing jurisdiction stays invalid_request", () => {
    const r = parseV1(SearchRequestV1, { query: "x" });
    expect(!r.ok && r.error.error).toBe("invalid_request");
  });
});

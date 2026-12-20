import { createHmac, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  LegalApiTokenConfigSchema,
  LegalApiTokenPayload,
  legalSubjectOf,
  signLegalApiToken,
  verifyLegalApiToken,
} from "../src/index.js";

const key = randomBytes(32);
const key2 = randomBytes(32);
const subjectKey = randomBytes(32);
const NOW = 1_800_000_000;
const sub = legalSubjectOf("lic_123", subjectKey);
const payload = { sub, iat: NOW, exp: NOW + 900, plan: "pro" };
const keys = new Map([["k1", key]]);

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function macOf(head: string, k: Buffer = key) {
  return createHmac("sha256", k).update(head).digest("base64url");
}
function forge(p: unknown, k: Buffer = key, kid = "k1") {
  const head = `pla1.${kid}.${b64(p)}`;
  return `${head}.${macOf(head, k)}`;
}

describe("jeton legal-api", () => {
  it("round-trips a token", () => {
    const t = signLegalApiToken(payload, { kid: "k1", key });
    const r = verifyLegalApiToken(t, keys, NOW);
    expect(r).toEqual({ ok: true, payload: { aud: "legal-api", ...payload } });
  });
  it("rejects a token signed with another key", () => {
    const t = signLegalApiToken(payload, { kid: "k1", key: key2 });
    expect(verifyLegalApiToken(t, keys, NOW)).toEqual({ ok: false, reason: "bad_mac" });
  });
  it("rejects an expired token beyond 60 s of skew", () => {
    const t = signLegalApiToken(payload, { kid: "k1", key });
    expect(verifyLegalApiToken(t, keys, NOW + 900 + 61)).toEqual({ ok: false, reason: "expired" });
  });
  it("accepts an expired token within the skew", () => {
    const t = signLegalApiToken(payload, { kid: "k1", key });
    expect(verifyLegalApiToken(t, keys, NOW + 900 + 60).ok).toBe(true);
  });
  it("rejects a not-yet-valid token beyond skew", () => {
    const t = signLegalApiToken(payload, { kid: "k1", key });
    expect(verifyLegalApiToken(t, keys, NOW - 61)).toEqual({ ok: false, reason: "not_yet_valid" });
    expect(verifyLegalApiToken(t, keys, NOW - 60).ok).toBe(true);
  });
  it("rejects an audience other than legal-api", () => {
    const t = forge({ aud: "other", ...payload });
    expect(verifyLegalApiToken(t, keys, NOW)).toEqual({ ok: false, reason: "bad_audience" });
  });
  it("rejects extra payload keys as malformed", () => {
    const t = forge({ aud: "legal-api", ...payload, email: "a@b.c" });
    expect(verifyLegalApiToken(t, keys, NOW)).toEqual({ ok: false, reason: "malformed" });
  });
  it("refuses to sign a token longer than 15 minutes", () => {
    expect(() => signLegalApiToken({ ...payload, exp: NOW + 901 }, { kid: "k1", key })).toThrow();
    expect(() => signLegalApiToken({ ...payload, exp: NOW }, { kid: "k1", key })).toThrow();
    expect(() => signLegalApiToken({ ...payload, exp: NOW + 600 }, { kid: "k1", key }, 600)).not.toThrow();
    expect(() => signLegalApiToken({ ...payload, exp: NOW + 601 }, { kid: "k1", key }, 600)).toThrow();
    expect(() => signLegalApiToken(payload, { kid: "k1", key }, 901)).toThrow();
  });
  it("verify reports ttl_too_long against the configured max", () => {
    const t = signLegalApiToken(payload, { kid: "k1", key });
    expect(verifyLegalApiToken(t, keys, NOW, 60, 600)).toEqual({ ok: false, reason: "ttl_too_long" });
    const t2 = forge({ aud: "legal-api", ...payload, exp: NOW + 5000 });
    expect(verifyLegalApiToken(t2, keys, NOW)).toEqual({ ok: false, reason: "ttl_too_long" });
  });
  it("accepts the previous kid during rotation", () => {
    const both = new Map([["k1", key], ["k2", key2]]);
    const old = signLegalApiToken(payload, { kid: "k1", key });
    const fresh = signLegalApiToken(payload, { kid: "k2", key: key2 });
    expect(verifyLegalApiToken(old, both, NOW).ok).toBe(true);
    expect(verifyLegalApiToken(fresh, both, NOW).ok).toBe(true);
  });
  it("unknown kid", () => {
    const t = signLegalApiToken(payload, { kid: "k9", key });
    expect(verifyLegalApiToken(t, keys, NOW)).toEqual({ ok: false, reason: "unknown_kid" });
  });
  it("ignores verification keys shorter than 32 bytes", () => {
    const t = signLegalApiToken(payload, { kid: "k1", key });
    expect(verifyLegalApiToken(t, new Map([["k1", key.subarray(0, 16)]]), NOW)).toEqual({ ok: false, reason: "unknown_kid" });
  });
  it("tampered payload is bad_mac", () => {
    const t = signLegalApiToken(payload, { kid: "k1", key });
    const parts = t.split(".");
    const p = parts[2]!;
    const swap = p[5] === "A" ? "B" : "A";
    parts[2] = p.slice(0, 5) + swap + p.slice(6);
    expect(verifyLegalApiToken(parts.join("."), keys, NOW)).toEqual({ ok: false, reason: "bad_mac" });
  });
  it("rejects non-canonical base64url", () => {
    const t = signLegalApiToken(payload, { kid: "k1", key });
    const [a, kid, p, m] = t.split(".");
    for (const bad of [`${a}.${kid}.${p}=.${m}`, `${a}.${kid}.${p}.${m}=`, `${a}.${kid}.${p}+.${m}`]) {
      const r = verifyLegalApiToken(bad, keys, NOW);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(["malformed", "bad_mac"]).toContain(r.reason);
    }
  });
  it("rejects malformed shapes", () => {
    for (const t of ["", "x", "pla1.k1.abc", "pla2.k1.a.b", "pla1..a.b", "pla1.k1.a.b.c", "pla1.k 1.a.b"]) {
      expect(verifyLegalApiToken(t, keys, NOW)).toEqual({ ok: false, reason: "malformed" });
    }
  });
  it("rejects a token over 2048 chars as malformed", () => {
    expect(verifyLegalApiToken("pla1.k1." + "A".repeat(2100) + ".AAAA", keys, NOW)).toEqual({ ok: false, reason: "malformed" });
  });
  it("rejects a non-JSON payload as malformed", () => {
    const head = `pla1.k1.${Buffer.from("not json").toString("base64url")}`;
    expect(verifyLegalApiToken(`${head}.${macOf(head)}`, keys, NOW)).toEqual({ ok: false, reason: "malformed" });
  });
  it("sign refuses a key under 32 bytes and a bad kid", () => {
    expect(() => signLegalApiToken(payload, { kid: "k1", key: randomBytes(31) })).toThrow();
    expect(() => signLegalApiToken(payload, { kid: "k.1", key })).toThrow();
    expect(() => signLegalApiToken(payload, { kid: "", key })).toThrow();
    expect(() => signLegalApiToken(payload, { kid: "x".repeat(33), key })).toThrow();
  });
  it("sign refuses an invalid sub", () => {
    expect(() => signLegalApiToken({ ...payload, sub: "a@b.c" }, { kid: "k1", key })).toThrow();
  });
  it("the payload contains no email or license key", () => {
    const licenseId = "LIC-SECRET-KEY-9999";
    const email = "jean.dupont@example.com";
    const s = legalSubjectOf(licenseId, subjectKey);
    const t = signLegalApiToken({ sub: s, iat: NOW, exp: NOW + 900, plan: "pro" }, { kid: "k1", key });
    const raw = Buffer.from(t.split(".")[2]!, "base64url").toString("utf8");
    const decoded = JSON.parse(raw) as Record<string, unknown>;
    expect(Object.keys(decoded).sort()).toEqual(["aud", "exp", "iat", "plan", "sub"]);
    expect(t).not.toContain(licenseId);
    expect(t).not.toContain(email);
    expect(raw).not.toContain(licenseId);
  });
  it("legalSubjectOf is stable and 22 characters", () => {
    const a = legalSubjectOf("lic_123", subjectKey);
    expect(a).toBe(legalSubjectOf("lic_123", subjectKey));
    expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(legalSubjectOf("lic_124", subjectKey)).not.toBe(a);
    expect(legalSubjectOf("lic_123", randomBytes(32))).not.toBe(a);
  });
  it("token config schema bounds", () => {
    expect(LegalApiTokenConfigSchema.parse({})).toEqual({ ttlSec: 900, skewSec: 60 });
    expect(LegalApiTokenConfigSchema.safeParse({ ttlSec: 901 }).success).toBe(false);
    expect(LegalApiTokenConfigSchema.safeParse({ ttlSec: 59 }).success).toBe(false);
    expect(LegalApiTokenConfigSchema.safeParse({ skewSec: 301 }).success).toBe(false);
    expect(LegalApiTokenConfigSchema.safeParse({ skewSec: -1 }).success).toBe(false);
    expect(LegalApiTokenConfigSchema.safeParse({ ttlSec: 900, extra: 1 }).success).toBe(false);
  });
  it("verify throws on non-finite or out-of-range time params (never fails open)", () => {
    const t = signLegalApiToken(payload, { kid: "k1", key });
    const bad = [NaN, Infinity, -Infinity, 1.5];
    for (const v of bad) {
      expect(() => verifyLegalApiToken(t, keys, v)).toThrow();
      expect(() => verifyLegalApiToken(t, keys, NOW, v)).toThrow();
      expect(() => verifyLegalApiToken(t, keys, NOW, 60, v)).toThrow();
    }
    expect(() => verifyLegalApiToken(t, keys, -1)).toThrow();
    expect(() => verifyLegalApiToken(t, keys, NOW, -1)).toThrow();
    expect(() => verifyLegalApiToken(t, keys, NOW, 301)).toThrow();
    expect(() => verifyLegalApiToken(t, keys, NOW, 60, 0)).toThrow();
    expect(() => verifyLegalApiToken(t, keys, NOW, 60, 901)).toThrow();
    expect(() => verifyLegalApiToken(t, keys, NOW, 300, 900)).not.toThrow();
  });
  it("legalSubjectOf refuses an empty license id", () => {
    expect(() => legalSubjectOf("", subjectKey)).toThrow();
  });
  it("plan is a bounded slug, not free text", () => {
    expect(() => signLegalApiToken({ ...payload, plan: "Jean Dupont" }, { kid: "k1", key })).toThrow();
    expect(() => signLegalApiToken({ ...payload, plan: "" }, { kid: "k1", key })).toThrow();
    expect(() => signLegalApiToken({ ...payload, plan: "pro_2-x" }, { kid: "k1", key })).not.toThrow();
    const t = forge({ aud: "legal-api", ...payload, plan: "Jean Dupont" });
    expect(verifyLegalApiToken(t, keys, NOW)).toEqual({ ok: false, reason: "malformed" });
    try {
      signLegalApiToken({ ...payload, plan: "Jean Dupont" }, { kid: "k1", key });
    } catch (e) {
      expect(String((e as Error).message)).not.toContain("Jean");
    }
  });
  it("payload schema is strict", () => {
    expect(LegalApiTokenPayload.safeParse({ aud: "legal-api", ...payload, x: 1 }).success).toBe(false);
  });
});

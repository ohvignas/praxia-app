/** `POST /v1/resolve` (plan 02 t2 PR 2) : ajout au contrat, sans toucher aux schémas existants. */
import { describe, expect, it } from "vitest";

import { DEFAULT_LIMITS, GetRequestV1, ResolveRequestV1, ResolveResponseV1, buildLogRecord, parseV1 } from "../src/index.js";

describe("ResolveRequestV1", () => {
  it("accepte un texte et une date facultative", () => {
    expect(parseV1(ResolveRequestV1, { jurisdiction: "FR", text: "article 1240 du code civil" }).ok).toBe(true);
    expect(parseV1(ResolveRequestV1, { jurisdiction: "FR", text: "article 1240 du code civil", refDate: "2020-01-01" }).ok).toBe(true);
  });

  it("refuse un texte vide, trop long, une clé inconnue ; autre juridiction : unsupported_jurisdiction", () => {
    for (const body of [
      { jurisdiction: "FR", text: "   " },
      { jurisdiction: "FR", text: "x".repeat(DEFAULT_LIMITS.queryChars + 1) },
      { jurisdiction: "FR", text: "a", extra: 1 },
      { jurisdiction: "FR", text: "a", refDate: "2020-13-45" },
    ]) {
      const r = parseV1(ResolveRequestV1, body);
      expect(r.ok ? null : r.error.error).toBe("invalid_request");
    }
    const other = parseV1(ResolveRequestV1, { jurisdiction: "BE", text: "a" });
    expect(other.ok ? null : other.error.error).toBe("unsupported_jurisdiction");
  });
});

describe("ResolveResponseV1", () => {
  it("strict : confidence exact | ambiguous seulement", () => {
    const ok = { baseVersion: "v", matches: [{ id: "legi:LEGIARTI000032041571", citation: "C. civ., art. 1240", confidence: "exact" }] };
    expect(ResolveResponseV1.safeParse(ok).success).toBe(true);
    expect(ResolveResponseV1.safeParse({ ...ok, matches: [{ ...ok.matches[0], confidence: "probable" }] }).success).toBe(false);
    expect(ResolveResponseV1.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });
});

describe("GetRequestV1 (documents:batchGet)", () => {
  it("au plus getIdsMax identifiants", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => ({ scheme: "legiarti", value: `LEGIARTI${String(i).padStart(12, "0")}` }));
    expect(parseV1(GetRequestV1, { jurisdiction: "FR", ids: ids(DEFAULT_LIMITS.getIdsMax) }).ok).toBe(true);
    expect(parseV1(GetRequestV1, { jurisdiction: "FR", ids: ids(DEFAULT_LIMITS.getIdsMax + 1) }).ok).toBe(false);
  });
});

describe("journal", () => {
  it("route resolve acceptée par le journal", () => {
    const rec = buildLogRecord(
      { route: "resolve", status: 200, durationMs: 1, queryText: "article 1240 du code civil", resultCount: 1, baseVersion: "v", errorCode: null },
      null,
      Buffer.alloc(32, 1),
    );
    expect(rec.route).toBe("resolve");
  });
});

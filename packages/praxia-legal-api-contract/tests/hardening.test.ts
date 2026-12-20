import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIMITS,
  GetRequestV1,
  LinksRequestV1,
  SearchRequestV1,
  buildV1Schemas,
  ApiErrorV1,
  SearchHitV1,
  LegalApiLimitsSchema,
  LegalApiLimitsEnvSchema,
  LegalApiEndpointConfigSchema,
  LegalApiTokenConfigSchema,
  LegalApiTokenConfigEnvSchema,
  LegalApiTokenPayload,
  LegalApiKeyringSchema,
  LegalApiLogRecordV1,
  ServerSearchFiltersSchema,
  DocumentV1,
  GetResponseV1,
  LinksResponseV1,
  SearchResponseV1,
  StatusResponseV1,
  isOfficialIdent,
  parseV1,
  sanitizeIssues,
} from "../src/index.js";

const SECRETS = ["Jean Dupont", "Marie Durand", "Zorglub", "Martin"];

function expectNoLeak(result: unknown) {
  const text = JSON.stringify(result);
  for (const s of SECRETS) expect(text).not.toContain(s);
}

describe("parseV1 : erreurs sans écho de l'entrée", () => {
  it("returns data on success", () => {
    const r = parseV1(SearchRequestV1, { jurisdiction: "FR", query: "x" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.k).toBe(8);
  });
  it("unknown enum value", () => {
    const r = parseV1(GetRequestV1, { jurisdiction: "FR", ids: [{ scheme: "Jean Dupont", value: "Marie Durand" }] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toEqual({ error: "invalid_request" });
    expectNoLeak(r);
  });
  it("unknown key at top level", () => {
    const r = parseV1(SearchRequestV1, { jurisdiction: "FR", query: "x", "Marie Durand": 1 });
    expect(r.ok).toBe(false);
    expectNoLeak(r);
  });
  it("unknown key inside filters", () => {
    const r = parseV1(SearchRequestV1, { jurisdiction: "FR", query: "x", filters: { "Marie Durand": "Zorglub" } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.some((i) => i.code === "unrecognized_keys")).toBe(true);
    expectNoLeak(r);
  });
  it("wrong literal jurisdiction", () => {
    const r = parseV1(SearchRequestV1, { jurisdiction: "Jean Dupont", query: "x" });
    expect(r.ok).toBe(false);
    expectNoLeak(r);
  });
  it("invalid official id", () => {
    const r = parseV1(GetRequestV1, { jurisdiction: "FR", ids: [{ scheme: "pourvoi", value: "Jean Dupont" }] });
    expect(r.ok).toBe(false);
    expectNoLeak(r);
  });
  it("invalid link key", () => {
    const r = parseV1(LinksRequestV1, { jurisdiction: "FR", id: "Jean Dupont" });
    expect(r.ok).toBe(false);
    expectNoLeak(r);
  });
  it("issues keep only code and path", () => {
    const r = parseV1(SearchRequestV1, { jurisdiction: "BE", query: "" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      for (const i of r.issues) expect(Object.keys(i).sort()).toEqual(["code", "path"]);
    }
  });
  it("sanitizeIssues is exported and strips everything else", () => {
    const res = SearchRequestV1.safeParse({ jurisdiction: "Martin", query: "x" });
    expect(res.success).toBe(false);
    if (!res.success) expectNoLeak(sanitizeIssues(res.error));
  });
});

describe("buildV1Schemas revérifie le plafond", () => {
  it("throws when a limit is above its default", () => {
    expect(() => buildV1Schemas({ ...DEFAULT_LIMITS, kMax: 1000 })).toThrow();
  });
  it("accepts the defaults", () => {
    expect(() => buildV1Schemas({ ...DEFAULT_LIMITS })).not.toThrow();
  });
});

describe("identifiants officiels stricts", () => {
  it("ECLI : codes de juridiction français listés, pas de nom", () => {
    expect(isOfficialIdent("ecli", "ECLI:FR:CCASS:2020:C100123")).toBe(true);
    for (const e of [
      "ECLI:FR:CECHR:2020:432154.20200101",
      "ECLI:FR:CESSR:2019:421374.20190710",
      "ECLI:FR:CC:2020:2020.800.DC",
      "ECLI:FR:CAAPA:2021:20PA01234.20210601",
    ]) expect(isOfficialIdent("ecli", e), e).toBe(true);
    expect(isOfficialIdent("ecli", "ECLI:FR:DUPONT:2020:1")).toBe(false);
    expect(isOfficialIdent("ecli", "ECLI:FR:CCASSABCDEF:2020:1")).toBe(false);
    expect(isOfficialIdent("ecli", "ecli:fr:jean dupont:2020:martin")).toBe(false);
    expect(isOfficialIdent("ecli", "ECLI:FR:DUPONT:2020:MARTIN")).toBe(false);
  });
  it("acco et qe : majorité de chiffres", () => {
    expect(isOfficialIdent("acco", "Jean-Dupont-1990")).toBe(false);
    expect(isOfficialIdent("qe", "durand.2021")).toBe(false);
    expect(isOfficialIdent("acco", "T07521001234")).toBe(true);
    expect(isOfficialIdent("qe", "2020-1234")).toBe(true);
  });
  it("BOI : la forme du plan 4 est conservée", () => {
    // Risque résiduel connu : des segments alphabétiques (≤ 12 caractères) passent, comme dans
    // normalizeIdent (ex. BOI-DUPONT-JEAN-20230101). Contrôle de forme seulement, pas de lexique.
    expect(isOfficialIdent("boi", "BOI-TVA-CHAMP-10-20230101")).toBe(true);
  });
  it("refuse le ı sans point (lookalike)", () => {
    expect(isOfficialIdent("legiarti", "legıartı000006900848")).toBe(false);
  });
  it("refuse les espaces de bord et internes", () => {
    expect(isOfficialIdent("legiarti", " LEGIARTI000006900848 ")).toBe(false);
    expect(isOfficialIdent("pourvoi", "20 12 345")).toBe(false);
    expect(isOfficialIdent("celex", "32016R 0679")).toBe(false);
  });
});

describe("aucun schéma exporté n'accepte de clé libre", () => {
  const typeNames = new Set<string>();
  const walk = (node: unknown, seen = new Set<unknown>()) => {
    if (typeof node !== "object" || node === null || seen.has(node)) return;
    seen.add(node);
    const def = (node as { _def?: Record<string, unknown> })._def;
    if (def === undefined) return;
    typeNames.add(String(def.typeName));
    if (def.typeName === "ZodObject") {
      const catchall = def.catchall as { _def?: { typeName?: string } };
      expect(catchall._def?.typeName).toBe("ZodNever");
      expect(def.unknownKeys).toBe("strict");
    }
    const shape = typeof def.shape === "function" ? (def.shape as () => Record<string, unknown>)() : {};
    for (const child of [...Object.values(shape), def.type, def.innerType, def.schema, def.left, def.right,
      ...(Array.isArray(def.options) ? (def.options as unknown[]) : []), def.valueType, def.keyType]) walk(child, seen);
  };
  it("has no z.record and only strict objects", () => {
    for (const s of [SearchRequestV1, GetRequestV1, LinksRequestV1, SearchResponseV1, GetResponseV1,
      DocumentV1, LinksResponseV1, StatusResponseV1, ApiErrorV1, SearchHitV1, LegalApiLimitsSchema,
      LegalApiLimitsEnvSchema, LegalApiEndpointConfigSchema, LegalApiTokenConfigSchema, LegalApiTokenConfigEnvSchema,
      LegalApiTokenPayload, LegalApiKeyringSchema, LegalApiLogRecordV1, ServerSearchFiltersSchema]) walk(s);
    expect(typeNames.has("ZodObject")).toBe(true);
    expect(typeNames.has("ZodRecord")).toBe(false);
  });
});

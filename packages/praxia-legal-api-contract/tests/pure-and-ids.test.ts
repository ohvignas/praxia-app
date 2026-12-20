import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { GetRequestV1, LinksRequestV1, ServerSearchFiltersSchema, isOfficialIdent } from "../src/index.js";

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// La parité avec @praxia/legal-server-index (énumérations, clés de filtres, normalizeIdent) sera testée
// côté legal-server-index quand les deux packages seront sur main ; ici, vecteurs figés seulement.
describe("identifiants officiels (vecteurs figés)", () => {
  it("search filters stay strict", () => {
    expect(ServerSearchFiltersSchema.safeParse({ magistrate: "x" }).success).toBe(false);
  });

  const valid: Record<string, string[]> = {
    legiarti: ["LEGIARTI000006900848", "legiarti000006900848"],
    legitext: ["LEGITEXT000006070721"],
    kaliarti: ["KALIARTI000005843747"],
    kalitext: ["KALITEXT000005627666"],
    kalicont: ["KALICONT000005635234"],
    jorftext: ["JORFTEXT000000123456"],
    cetatext: ["CETATEXT000008123456"],
    constext: ["CONSTEXT000017665001"],
    ecli: ["ECLI:FR:CCASS:2020:C100123", "ecli:fr:ccass:2020:c100123"],
    pourvoi: ["20-12.345", "2012345"],
    nor: ["MTRT1234567A", "mtrt1234567a"],
    idcc: ["1486", "44"],
    requete: ["123456"],
    dc_qpc: ["2010-1-QPC", "2019-794-DC"],
    celex: ["32016R0679", "32016R0679(01)"],
    cjue_affaire: ["C-123/20", "T-45/19"],
    eli: ["https://www.legifrance.gouv.fr/eli/loi/2016/2/10/JUSX1519127L/jo/texte"],
    boi: ["BOI-TVA-CHAMP-10-20230101"],
  };
  const invalid: Record<string, string[]> = {
    legiarti: ["LEGITEXT000006900848", "LEGIARTI12", "Jean Dupont", ""],
    legitext: ["LEGIARTI000006070721"],
    kaliarti: ["KALITEXT000005843747"],
    kalitext: ["x"],
    kalicont: ["KALICONT1"],
    jorftext: ["JORFTEXT00000012345"],
    cetatext: ["CETATEXT"],
    constext: ["CONSTEXT000017665001X"],
    ecli: ["ECLI:DE:BGH:2020:1", "Dupont"],
    pourvoi: ["Jean Dupont", "20-12", "20-12.34"],
    nor: ["MTRT123456A", "mtrt"],
    idcc: ["12345", "abc"],
    requete: ["1234", "12345678"],
    dc_qpc: ["2010-QPC", "Dupont"],
    celex: ["abc", "32016"],
    cjue_affaire: ["C-123", "Dupont c/ Martin"],
    eli: ["http://www.legifrance.gouv.fr/eli/x", "https://evil.example/eli/x"],
    boi: ["BOI", "BOI-TVA-1"],
  };
  // ASCII imprimable sans espace exigé : variantes avec espaces refusées.
  it("rejects whitespace variants", () => {
    for (const [scheme, v] of [
      ["legiarti", " LEGIARTI000006900848 "],
      ["pourvoi", "20 12 345"],
      ["dc_qpc", "2019-794 DC"],
      ["cjue_affaire", "T 45/19"],
    ] as const) {
      expect(isOfficialIdent(scheme, v)).toBe(false);
    }
  });
  it.each(Object.keys(valid))("isOfficialIdent: %s", (scheme) => {
    for (const v of valid[scheme] ?? []) {
      expect(isOfficialIdent(scheme as never, v), `local ${v}`).toBe(true);
    }
    for (const v of invalid[scheme] ?? []) {
      expect(isOfficialIdent(scheme as never, v), `local ${v}`).toBe(false);
    }
  });
});

describe("schemes without a server rule", () => {
  it("judilibre is 24 lowercase hex", () => {
    expect(isOfficialIdent("judilibre", "5fca1a0e9d1c8b0012345678")).toBe(true);
    expect(isOfficialIdent("judilibre", "Dupont c/ Martin")).toBe(false);
    expect(isOfficialIdent("judilibre", "5FCA1A0E9D1C8B0012345678")).toBe(false);
  });
  it("cedh_requete is n/yy", () => {
    expect(isOfficialIdent("cedh_requete", "12345/19")).toBe(true);
    expect(isOfficialIdent("cedh_requete", "Dupont")).toBe(false);
  });
  it("acco and qe are short tokens with a digit, no spaces", () => {
    expect(isOfficialIdent("acco", "T07521001234")).toBe(true);
    expect(isOfficialIdent("qe", "2020-1234")).toBe(true);
    expect(isOfficialIdent("acco", "accord de la société Durand")).toBe(false);
    expect(isOfficialIdent("acco", "abcdef")).toBe(false);
    expect(isOfficialIdent("qe", "a".repeat(65) + "1")).toBe(false);
  });
});

describe("get ids are official identifiers", () => {
  const get = (scheme: string, value: string) =>
    GetRequestV1.safeParse({ jurisdiction: "FR", ids: [{ scheme, value }] });
  it("refuses free text", () => {
    expect(get("pourvoi", "Jean Dupont").success).toBe(false);
    expect(get("acco", "accord de la société Durand").success).toBe(false);
    expect(get("judilibre", "Dupont c/ Martin").success).toBe(false);
  });
  it("does not echo the value in the issue message", () => {
    const r = get("pourvoi", "Jean Dupont");
    expect(JSON.stringify(r.error?.issues)).not.toContain("Dupont");
  });
  it("accepts valid samples", () => {
    for (const [s, v] of [
      ["ecli", "ECLI:FR:CCASS:2020:C100123"],
      ["pourvoi", "20-12.345"],
      ["legiarti", "LEGIARTI000006900848"],
      ["jorftext", "JORFTEXT000000123456"],
      ["nor", "MTRT1234567A"],
      ["celex", "32016R0679"],
    ] as const) {
      expect(get(s, v).success, `${s} ${v}`).toBe(true);
    }
  });
});

describe("links id is a workKey/versionKey", () => {
  const links = (id: string) => LinksRequestV1.safeParse({ jurisdiction: "FR", id });
  it("refuses free text", () => {
    expect(links("Jean Dupont").success).toBe(false);
    expect(links("legiarti:Dupont").success).toBe(false);
    expect(links("quelle est la loi applicable à mon contrat").success).toBe(false);
    expect(links("legiarti:LEGIARTI000006900848@hier").success).toBe(false);
  });
  it("accepts work keys and refuses @date version keys (R11)", () => {
    expect(links("legiarti:LEGIARTI000006900848").success).toBe(true);
    expect(links("legiarti:LEGIARTI000006900848@2015-01-01").success).toBe(false);
    expect(links("ecli:ECLI:FR:CCASS:2020:C100123").success).toBe(true);
    expect(links("pourvoi:20-12.345").success).toBe(true);
    expect(links("nor:MTRT1234567A").success).toBe(true);
    expect(links("celex:32016R0679").success).toBe(true);
  });
  it("keeps the 200 chars cap", () => {
    expect(links("acco:" + "1".repeat(300)).success).toBe(false);
  });
});

describe("le graphe de dépendances runtime est pur", () => {
  const DENY = [/^better-sqlite3/, /^sqlite-vec/];
  const pkgJson = (dir: string) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Record<string, unknown>;

  function locate(name: string, from: string): string {
    let dir = from;
    for (;;) {
      const candidate = join(dir, "node_modules", name);
      if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
      const parent = dirname(dir);
      if (parent === dir) throw new Error(`introuvable: ${name}`);
      dir = parent;
    }
  }
  function hasNodeFile(dir: string, depth = 0): boolean {
    if (depth > 6) return false;
    return readdirSync(dir, { withFileTypes: true }).some((e) => {
      if (e.name === "node_modules") return false;
      if (e.isDirectory()) return hasNodeFile(join(dir, e.name), depth + 1);
      return e.name.endsWith(".node");
    });
  }

  it("declares zod as the only runtime dependency", () => {
    expect(Object.keys(pkgJson(pkgDir).dependencies as object)).toEqual(["zod"]);
  });

  it("reaches no native package", () => {
    const seen = new Set<string>();
    const walk = (name: string, from: string) => {
      const dir = locate(name, from);
      if (seen.has(dir)) return;
      seen.add(dir);
      expect(DENY.some((re) => re.test(name)), `denylist: ${name}`).toBe(false);
      const pj = pkgJson(dir);
      expect(existsSync(join(dir, "binding.gyp")), `binding.gyp: ${name}`).toBe(false);
      expect(pj.gypfile === true, `gypfile: ${name}`).toBe(false);
      const scripts = (pj.scripts ?? {}) as Record<string, string>;
      for (const k of ["install", "postinstall"]) {
        expect(/node-gyp|prebuild/.test(scripts[k] ?? ""), `${k} script: ${name}`).toBe(false);
      }
      expect(hasNodeFile(dir), `.node file: ${name}`).toBe(false);
      for (const dep of Object.keys((pj.dependencies ?? {}))) walk(dep, dir);
    };
    for (const dep of Object.keys(pkgJson(pkgDir).dependencies as object)) walk(dep, pkgDir);
    expect(seen.size).toBeGreaterThan(0);
  });
});

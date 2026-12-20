// Non-régression S6b sur un échantillon du jeu de biais E3 (écrit par une autre
// main que le banc), avec un faux runtime GLiNER dont la sortie est fixée dans
// la fixture. Le vrai modèle n'est pas chargé : voir `bench/s6b-bench.mjs`.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detect, setGlinerDetector } from "../src/detector.js";
import type { GlinerDetector, PiiEntity } from "../src/index.js";

interface Sample {
  text: string;
  names?: string[];
  gliner: string[];
}
const fixture = JSON.parse(
  readFileSync(fileURLToPath(new URL("./fixtures/e3-bias-sample.json", import.meta.url)), "utf8"),
) as { positives: Sample[]; negatives: Sample[] };
const SURNAMES = fileURLToPath(new URL("./fixtures/surnames-fixture.txt", import.meta.url));

/** Faux runtime GLiNER : les spans `gliner` de l'échantillon, en person_name à 0,9. */
function fakeGliner(spans: readonly string[]): GlinerDetector {
  return {
    detect(text: string): Promise<PiiEntity[]> {
      return Promise.resolve(
        spans.map((s) => {
          const start = text.indexOf(s);
          return {
            type: "person_name" as const,
            method: "gliner" as const,
            start,
            end: start + s.length,
            value: s,
            confidence: 0.9,
          };
        }),
      );
    },
  };
}

/** Chaque lettre de chaque mot capitalisé du nom est couverte par un person_name (métrique du banc E3). */
function nameCovered(text: string, name: string, persons: readonly PiiEntity[]): boolean {
  const at = text.indexOf(name);
  for (const m of name.matchAll(/[\p{L}\p{M}]+/gu)) {
    if (!/\p{Lu}/u.test(m[0])) continue;
    for (let i = at + m.index; i < at + m.index + m[0].length; i++) {
      if (!persons.some((p) => p.start <= i && i < p.end)) return false;
    }
  }
  return true;
}

async function personsOf(s: Sample, strict: boolean): Promise<PiiEntity[]> {
  setGlinerDetector(fakeGliner(s.gliner));
  const { entities } = await detect(s.text, strict ? { requireGliner: true } : {});
  return entities.filter((e) => e.type === "person_name");
}

describe("S6b — non-régression sur l'échantillon du jeu de biais (20 + 20)", () => {
  const saved = process.env["PRAXIA_PII_SURNAMES_PATH"];
  beforeEach(() => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = SURNAMES;
  });
  afterEach(() => {
    setGlinerDetector(null);
    if (saved === undefined) delete process.env["PRAXIA_PII_SURNAMES_PATH"];
    else process.env["PRAXIA_PII_SURNAMES_PATH"] = saved;
  });

  it.each(fixture.positives)("positif : tous les noms couverts — $text", async (s) => {
    const persons = await personsOf(s, true);
    for (const name of s.names ?? []) expect(nameCovered(s.text, name, persons), name).toBe(true);
  });

  it.each(fixture.negatives)("négatif : aucun person_name — $text", async (s) => {
    expect((await personsOf(s, true)).map((p) => p.value)).toEqual([]);
  });

  it("témoin S0 (chemin non strict, mêmes sorties GLiNER) : des noms manqués et des faux positifs", async () => {
    let missed = 0;
    for (const s of fixture.positives) {
      const persons = await personsOf(s, false);
      if (!(s.names ?? []).every((n) => nameCovered(s.text, n, persons))) missed++;
    }
    let fp = 0;
    for (const s of fixture.negatives) if ((await personsOf(s, false)).length > 0) fp++;
    expect(missed).toBeGreaterThan(0);
    expect(fp).toBeGreaterThan(0);
  });
});

describe("S6b — variantes de l'échantillon de biais (r1)", () => {
  const saved = process.env["PRAXIA_PII_SURNAMES_PATH"];
  afterEach(() => {
    setGlinerDetector(null);
    if (saved === undefined) delete process.env["PRAXIA_PII_SURNAMES_PATH"];
    else process.env["PRAXIA_PII_SURNAMES_PATH"] = saved;
    vi.restoreAllMocks();
  });
  /** Noms couverts, positions prises dans `gold` (même longueur que le texte analysé). */
  const coveredIn = (gold: string, s: Sample, persons: readonly PiiEntity[]) =>
    (s.names ?? []).filter((n) => nameCovered(gold, n, persons)).length;

  it.each(fixture.positives.filter((s) => s.gliner.length > 0))(
    "minuscules : S6b couvre au moins autant que sans S6b — $text",
    async (s) => {
      process.env["PRAXIA_PII_SURNAMES_PATH"] = SURNAMES;
      const low: Sample = { text: s.text.toLowerCase(), gliner: s.gliner.map((g) => g.toLowerCase()) };
      const strict = coveredIn(s.text, s, await personsOf(low, true));
      const loose = coveredIn(s.text, s, await personsOf(low, false));
      expect(strict).toBeGreaterThanOrEqual(loose);
    },
  );

  it.each(fixture.positives)("multi-lignes, collé à une regex : noms couverts, rien en clair — $text", async (s) => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = SURNAMES;
    for (const suffix of ["\nRG 23/01234", " jean.martin@exemple.fr", "\nFR76 3000 6000 0112 3456 7890 189"]) {
      const v: Sample = { ...s, text: s.text + suffix };
      setGlinerDetector(fakeGliner(v.gliner));
      const { entities, redactedText } = await detect(v.text, { requireGliner: true });
      const persons = entities.filter((e) => e.type === "person_name");
      for (const name of s.names ?? []) {
        expect(nameCovered(v.text, name, persons), `${name} / ${JSON.stringify(suffix)}`).toBe(true);
      }
      expect(redactedText).not.toMatch(/RG 23|jean\.martin|FR76/u);
    }
  });

  it("sans liste : jamais moins de noms ni plus de faux positifs que sans S6b", async () => {
    delete process.env["PRAXIA_PII_SURNAMES_PATH"];
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const s of fixture.positives) {
      const strict = coveredIn(s.text, s, await personsOf(s, true));
      const loose = coveredIn(s.text, s, await personsOf(s, false));
      expect(strict, s.text).toBeGreaterThanOrEqual(loose);
    }
    for (const s of fixture.negatives) {
      const strict = (await personsOf(s, true)).map((p) => p.value);
      const loose = (await personsOf(s, false)).map((p) => p.value);
      expect(strict, s.text).toEqual(loose);
    }
  });
});

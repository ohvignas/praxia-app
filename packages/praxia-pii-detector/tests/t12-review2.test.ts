// Deuxième relecture de #376 : clés d'objet (B2), JSON non décodable (I4), performances (I5),
// normalisation avant regex et courriel déguisé (mineurs). Données fictives.
import { afterEach, describe, expect, it } from "vitest";
import {
  createDetectionCache,
  decodeJsonTexts,
  entitiesForRange,
  packBatches,
  PseudonymizationLeakError,
  PseudonymizationTimeoutError,
  pseudonymizeMessages,
  setGlinerDetector,
  BATCH_SEPARATOR,
  type GlinerDetector,
  type PiiEntity,
} from "../src/index.js";

afterEach(() => setGlinerDetector(null));

/** Faux GLiNER : « Jean Dupont » partout où il apparaît ; compte les appels. */
function fakeGliner(): GlinerDetector & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    detect(text: string): Promise<PiiEntity[]> {
      calls.push(text);
      return Promise.resolve(
        [...text.matchAll(/(?<!\p{L})Jean Dupont/gu)].map((m) => ({
          type: "person_name" as const,
          method: "gliner" as const,
          start: m.index,
          end: m.index + "Jean Dupont".length,
          value: "Jean Dupont",
          confidence: 0.99,
        })),
      );
    },
  };
}

const PHONE = "06 12 34 56 78";
const IBAN = "FR76 3000 6000 0112 3456 7890 189";
const EMAIL = "jean.dupont@cabinet-fictif.fr";

describe("B2 : clés d'objet", () => {
  it("decodeJsonTexts rend les clés comme feuilles et refait l'objet clé par clé", () => {
    const text = JSON.stringify({ [EMAIL]: { [PHONE]: "x" }, n: [1] });
    const d = decodeJsonTexts([text]);
    expect(d.leaves).toEqual([EMAIL, PHONE, "x", "n"]);
    expect(d.rebuild(d.leaves)).toEqual([text]);
    const masked = d.rebuild(["K1", "K2", "x", "n"]);
    expect(JSON.parse(masked[0]!)).toEqual({ K1: { K2: "x" }, n: [1] });
  });

  it("deux clés masquées en un même code ne s'écrasent jamais", () => {
    const d = decodeJsonTexts([JSON.stringify({ a: 1, b: 2 })]);
    expect(JSON.parse(d.rebuild(["C", "C"])[0]!)).toEqual({ C: 1, "C⟦K⟧": 2 });
  });

  it("courriel, téléphone, IBAN et nom en CLÉ d'une sortie d'outil : masqués", async () => {
    setGlinerDetector(fakeGliner());
    const out = JSON.stringify({ [EMAIL]: 1, [PHONE]: 2, [IBAN]: 3, "Jean Dupont": { "note": "ok" } });
    const { masked, map } = await pseudonymizeMessages([out], { requireGliner: true });
    for (const v of [EMAIL, PHONE, IBAN, "Jean Dupont"]) expect(masked[0]).not.toContain(v);
    expect(Object.values(map).sort()).toEqual([EMAIL, PHONE, IBAN, "Jean Dupont"].sort());
    const obj = JSON.parse(masked[0]!) as Record<string, unknown>;
    expect(Object.keys(obj)).toHaveLength(4);
  });
});

describe("I4 : JSON non décodable (tronqué, trop imbriqué)", () => {
  it("sortie MCP tronquée : téléphone après un \\n échappé ⇒ envoyée décodée, masquée", async () => {
    setGlinerDetector(fakeGliner());
    const full = JSON.stringify({ fiche: `Client\n${PHONE}`, nom: "Jean Dupont", suite: "x".repeat(50) });
    const truncated = full.slice(0, full.length - 30);
    expect(() => {
      JSON.parse(truncated);
    }).toThrow();
    const { masked } = await pseudonymizeMessages([truncated], { requireGliner: true });
    expect(masked[0]).not.toContain(PHONE);
    expect(masked[0]).not.toContain("Jean Dupont");
  });

  it("sortie MCP tronquée sans donnée qui subsiste : envoyée (nom masqué)", async () => {
    setGlinerDetector(fakeGliner());
    const truncated = JSON.stringify({ nom: "Jean Dupont", note: "rien\nde plus", x: "y".repeat(40) }).slice(0, -20);
    const { masked } = await pseudonymizeMessages([truncated], { requireGliner: true });
    expect(masked[0]).not.toContain("Jean Dupont");
  });

  it("9 niveaux de JSON dans une chaîne : la feuille trop profonde est décodée puis masquée", async () => {
    setGlinerDetector(fakeGliner());
    let text = JSON.stringify({ t: `Pièce\n${PHONE}` });
    for (let i = 0; i < 8; i += 1) text = JSON.stringify({ niveau: text });
    const d = decodeJsonTexts([text]);
    expect(d.checks).toHaveLength(0);
    expect(d.scanText()).toContain(PHONE);
    const { masked } = await pseudonymizeMessages([text], { requireGliner: true });
    expect(decodeJsonTexts(masked).scanText()).not.toContain(PHONE);
  });

  it("8 niveaux : entièrement décodés, téléphone masqué", async () => {
    setGlinerDetector(fakeGliner());
    let text = JSON.stringify({ t: `Pièce\n${PHONE}` });
    for (let i = 0; i < 7; i += 1) text = JSON.stringify({ niveau: text });
    expect(decodeJsonTexts([text]).checks).toHaveLength(0);
    const { masked } = await pseudonymizeMessages([text], { requireGliner: true });
    expect(masked[0]).not.toContain("06 12");
  });

  it("imbrication structurelle hors pile : RangeError (requête illisible)", () => {
    const deep = `${"[".repeat(200_000)}${"]".repeat(200_000)}`;
    expect(() => decodeJsonTexts([deep])).toThrow(RangeError);
  });

  it("texte libre commençant par un guillemet, sans échappement : jamais refusé", async () => {
    setGlinerDetector(fakeGliner());
    const { masked } = await pseudonymizeMessages(['"Bonjour, Jean Dupont nous appelle', "[Note] Jean Dupont"], {
      requireGliner: true,
    });
    for (const m of masked) expect(m).not.toContain("Jean Dupont");
  });
});

describe("I5 : performances", () => {
  it("lots : offsets ramenés à chaque feuille, entité à cheval coupée", () => {
    const leaves = [
      { index: 0, text: "Jean" },
      { index: 1, text: "Dupont habite ici" },
    ];
    const [batch] = packBatches(leaves, 1000);
    expect(batch!.text).toBe(`Jean${BATCH_SEPARATOR}Dupont habite ici`);
    const e: PiiEntity = { type: "person_name", method: "gliner", start: 0, end: 12, value: batch!.text.slice(0, 12), confidence: 1 };
    expect(entitiesForRange([e], "Jean", batch!.ranges[0]!)).toMatchObject([{ start: 0, end: 4, value: "Jean" }]);
    expect(entitiesForRange([e], "Dupont habite ici", batch!.ranges[1]!)).toMatchObject([
      { start: 0, end: 6, value: "Dupont" },
    ]);
    expect(packBatches(leaves, 10)).toHaveLength(2);
  });

  it("feuilles de moins de 2 lettres : regex seule, pas de GLiNER", async () => {
    const det = fakeGliner();
    setGlinerDetector(det);
    const { masked } = await pseudonymizeMessages([PHONE, "a", JSON.stringify({ i: 12, k: "42" })], {
      requireGliner: true,
    });
    expect(det.calls).toEqual([]);
    expect(masked[0]).not.toContain("06 12");
  });

  it("3 000 objets : moins de 50 appels au détecteur, cache borné à 2 000, nom masqué", async () => {
    const det = fakeGliner();
    setGlinerDetector(det);
    const rows = Array.from({ length: 3_000 }, (_, i) => ({ id: i, libelle: `Pièce numéro ${i}`, statut: "reçue" }));
    rows[1_234]!.libelle = "Courrier de Jean Dupont";
    const cache = createDetectionCache();
    const started = Date.now();
    const { masked } = await pseudonymizeMessages([JSON.stringify(rows)], { requireGliner: true, cache });
    expect(det.calls.length).toBeLessThan(50);
    expect(cache.size?.()).toBeLessThanOrEqual(2_000);
    expect(masked[0]).not.toContain("Jean Dupont");
    expect((JSON.parse(masked[0]!) as unknown[]).length).toBe(3_000);
    expect(Date.now() - started).toBeLessThan(20_000);
  }, 30_000);

  it("plafond global dépassé : PseudonymizationTimeoutError, rien ne part", async () => {
    setGlinerDetector({ detect: () => new Promise<PiiEntity[]>(() => undefined) });
    await expect(
      pseudonymizeMessages(["Dossier de Jean Dupont"], { requireGliner: true, timeoutMs: 50 }),
    ).rejects.toBeInstanceOf(PseudonymizationTimeoutError);
  });
});

describe("mineurs : normalisation avant regex, courriel déguisé", () => {
  it("chiffres pleine largeur ou U+200B dans un téléphone : jamais envoyés", async () => {
    setGlinerDetector(fakeGliner());
    for (const t of ["Tél. ０６ １２ ３４ ５６ ７８", "Tél. 06​12​34​56​78"]) {
      const res = await pseudonymizeMessages([t], { requireGliner: true }).then(
        (r) => r.masked[0]!,
        (e: unknown) => e,
      );
      if (typeof res === "string") {
        expect(res.replace(/\u200B/gu, "").normalize("NFKC")).not.toContain("0612345678");
        expect(res.normalize("NFKC")).not.toContain("06 12 34 56 78");
      } else expect(res).toBeInstanceOf(PseudonymizationLeakError);
    }
  });

  it("courriel écrit avec [at] / (dot) : masqué", async () => {
    setGlinerDetector(fakeGliner());
    const { masked } = await pseudonymizeMessages(["Écrire à jean.dupont [at] cabinet-fictif (dot) fr svp"], {
      requireGliner: true,
    });
    expect(masked[0]).not.toContain("jean.dupont");
    expect(masked[0]).toContain("svp");
  });
});

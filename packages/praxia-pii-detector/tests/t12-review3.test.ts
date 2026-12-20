// Troisième relecture de #376 : I4 contourné par les échappements \uXXXX (B1), délai et
// annulation des lots (I2), feuilles de 2 lettres (I3), suffixe de collision de clés (M4),
// « \n » littéral dans un texte brut (C6). Données fictives.
import { afterEach, describe, expect, it } from "vitest";
import {
  decodeJsonTexts,
  maskingTimeoutFor,
  PII_MASKING_TIMEOUT_MAX_MS,
  PseudonymizationLeakError,
  PseudonymizationTimeoutError,
  pseudonymizeMessages,
  rehydrate,
  setGlinerDetector,
  type GlinerDetector,
  type PiiEntity,
} from "../src/index.js";

afterEach(() => setGlinerDetector(null));

const NAMES = ["François Bérard", "Jean Dupont", "Li", "Wei"];

/** Faux GLiNER : les noms de NAMES, en mot entier ; compte les appels. */
function fakeGliner(): GlinerDetector & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    detect(text: string): Promise<PiiEntity[]> {
      calls.push(text);
      const out: PiiEntity[] = [];
      for (const name of NAMES) {
        // eslint-disable-next-line security/detect-non-literal-regexp -- noms constants du test, sans entrée utilisateur
        for (const m of text.matchAll(new RegExp(`(?<!\\p{L})${name}(?!\\p{L})`, "gu"))) {
          out.push({
            type: "person_name",
            method: "gliner",
            start: m.index,
            end: m.index + name.length,
            value: name,
            confidence: 0.99,
          });
        }
      }
      return Promise.resolve(out);
    },
  };
}

const PHONE = "06 12 34 56 78";
const ASCII = (s: string): string => s.replace(/[^\x20-\x7e]/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
/** Tout ce que voit le modèle, échappements décodés : aucune valeur ne doit y figurer. */
const seen = (masked: readonly string[]): string =>
  masked.map((m) => m.replace(/\\u([0-9a-fA-F]{4})/gu, (_, h: string) => String.fromCharCode(parseInt(h, 16)))).join("\n");

describe("B1 : feuilles non décodables envoyées DÉCODÉES puis masquées", () => {
  it("json.dumps ensure_ascii suivi de texte : « Fran\\u00e7ois B\\u00e9rard » jamais envoyé", async () => {
    setGlinerDetector(fakeGliner());
    const text = `${ASCII(JSON.stringify({ client: "François Bérard" }))} (2 résultats)`;
    expect(text).toContain("Fran\\u00e7ois");
    const { masked, map } = await pseudonymizeMessages([text], { requireGliner: true });
    expect(seen(masked)).not.toContain("François");
    expect(seen(masked)).not.toContain("Bérard");
    expect(masked[0]).not.toContain("\\u00e7");
    expect(rehydrate(masked[0]!, map)).toContain("François Bérard");
  });

  it("NDJSON avec \\n et téléphone : masqué au lieu d'être refusé en entier", async () => {
    setGlinerDetector(fakeGliner());
    const ndjson = [
      JSON.stringify({ fiche: `Client\n${PHONE}`, nom: "Jean Dupont" }),
      ASCII(JSON.stringify({ fiche: "Rappel", nom: "François Bérard" })),
    ].join("\n");
    const { masked } = await pseudonymizeMessages([ndjson], { requireGliner: true });
    for (const v of [PHONE, "Jean Dupont", "François", "Bérard"]) expect(seen(masked)).not.toContain(v);
    expect(masked[0]).toContain("Rappel");
  });

  it("JSON tronqué avec téléphone après \\n : masqué, plus de refus", async () => {
    setGlinerDetector(fakeGliner());
    const full = JSON.stringify({ fiche: `Client\n${PHONE}`, nom: "Jean Dupont", suite: "x".repeat(50) });
    const { masked } = await pseudonymizeMessages([full.slice(0, -30)], { requireGliner: true });
    expect(seen(masked)).not.toContain(PHONE);
    expect(seen(masked)).not.toContain("Jean Dupont");
  });

  it("chaîne JSON suivie de texte : « \"Jean\\u0020Dupont\" et suite »", async () => {
    setGlinerDetector(fakeGliner());
    const { masked } = await pseudonymizeMessages(['"Jean\\u0020Dupont" et suite'], { requireGliner: true });
    expect(seen(masked)).not.toContain("Jean Dupont");
  });

  it("9 niveaux d'imbrication : la feuille trop profonde est décodée puis masquée", async () => {
    setGlinerDetector(fakeGliner());
    let text = JSON.stringify({ t: `Pièce\n${PHONE}` });
    for (let i = 0; i < 8; i += 1) text = JSON.stringify({ niveau: text });
    const { masked } = await pseudonymizeMessages([text], { requireGliner: true });
    expect(seen(masked)).not.toContain(PHONE);
    expect(JSON.parse(masked[0]!)).toHaveProperty("niveau");
  });

  it("decodeJsonTexts : la feuille opaque est la version décodée", () => {
    const d = decodeJsonTexts(['{"a":"Fran\\u00e7ois" suite']);
    expect(d.leaves).toEqual(['{"a":"François" suite']);
  });
});

describe("C6 : texte brut avec « \\n » littéral", () => {
  it("téléphone collé à un \\n littéral : masqué", async () => {
    setGlinerDetector(fakeGliner());
    const { masked } = await pseudonymizeMessages([`Fiche client\\n${PHONE}\\nJean Dupont`], {
      requireGliner: true,
    });
    expect(seen(masked).replace(/\\n/gu, "\n")).not.toContain(PHONE);
    expect(masked[0]).not.toContain("Jean Dupont");
    expect(masked[0]).toContain("Fiche client\\n");
  });

  it("nom écrit en \\uXXXX dans un texte brut : jamais envoyé lisible", async () => {
    setGlinerDetector(fakeGliner());
    const res = await pseudonymizeMessages([`Client : ${ASCII("François Bérard")}`], { requireGliner: true }).then(
      (r) => r.masked,
      (e: unknown) => e,
    );
    if (Array.isArray(res)) expect(seen(res)).not.toContain("Bérard");
    else expect(res).toBeInstanceOf(PseudonymizationLeakError);
  });
});

describe("I2 : délai global, lots arrêtés, refus immédiat", () => {
  it("après le délai dépassé, aucun lot suivant n'est envoyé au détecteur", async () => {
    let calls = 0;
    setGlinerDetector({
      detect: () => {
        calls += 1;
        return new Promise<PiiEntity[]>((resolve) => setTimeout(() => resolve([]), 80));
      },
    });
    // Feuilles distinctes de ~3 000 caractères : un lot chacune.
    const leaves = Array.from({ length: 6 }, (_, i) => `Pièce ${i} ${"mot ".repeat(750)}`);
    await expect(pseudonymizeMessages(leaves, { requireGliner: true, timeoutMs: 100 })).rejects.toBeInstanceOf(
      PseudonymizationTimeoutError,
    );
    await new Promise((r) => setTimeout(r, 400));
    expect(calls).toBeLessThanOrEqual(2);
  });

  it("signal d'annulation : rejet sans attendre la fin des lots", async () => {
    setGlinerDetector({ detect: () => new Promise<PiiEntity[]>(() => undefined) });
    const ctl = new AbortController();
    const p = pseudonymizeMessages(["Dossier de Jean Dupont"], { requireGliner: true, signal: ctl.signal });
    ctl.abort();
    await expect(p).rejects.toBeInstanceOf(PseudonymizationTimeoutError);
  });

  it("estimation au-delà du plafond : refus immédiat, détecteur jamais appelé", async () => {
    const det = fakeGliner();
    setGlinerDetector(det);
    const rows = Array.from({ length: 20_000 }, (_, i) => ({ id: i, libelle: `Pièce numéro ${i} reçue au greffe` }));
    const started = Date.now();
    await expect(pseudonymizeMessages([JSON.stringify(rows)], { requireGliner: true })).rejects.toBeInstanceOf(
      PseudonymizationTimeoutError,
    );
    expect(det.calls).toEqual([]);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("plafond total de 120 s (hors marge de premier chargement)", () => {
    expect(PII_MASKING_TIMEOUT_MAX_MS).toBe(120_000);
    // 40 000 mots ≈ 113 fenêtres : l'estimation (30 s + 2,5 s × fenêtres ≈ 310 s) dépasse déjà largement le plafond ; inutile de balayer 8 Mo.
    const huge = ["mot ".repeat(40_000)];
    expect(maskingTimeoutFor(huge)).toBeLessThanOrEqual(PII_MASKING_TIMEOUT_MAX_MS + 60_000);
  });
});

describe("I3 : feuilles de 2 lettres", () => {
  it("{\"nom\":\"Li\",\"prenom\":\"Wei\"} : « Li » et « Wei » masqués", async () => {
    setGlinerDetector(fakeGliner());
    const { masked } = await pseudonymizeMessages([JSON.stringify({ nom: "Li", prenom: "Wei" })], {
      requireGliner: true,
    });
    const obj = JSON.parse(masked[0]!) as Record<string, string>;
    expect(obj["nom"]).not.toBe("Li");
    expect(obj["prenom"]).not.toBe("Wei");
  });
});

describe("M4 : collision de clés", () => {
  it("un suffixe « #3 » d'origine est conservé, les dossiers ne se mélangent pas", () => {
    const d = decodeJsonTexts([JSON.stringify({ a: 1, b: 2, c: 3 })]);
    const out = JSON.parse(d.rebuild(["K #3", "K #3", "K"])[0]!) as Record<string, number>;
    expect(Object.keys(out)).toHaveLength(3);
    expect(out["K #3"]).toBe(1);
    expect(out["K"]).toBe(3);
    const second = Object.keys(out).find((k) => out[k] === 2)!;
    expect(second.startsWith("K #3")).toBe(true);
  });

  it("clés « Jean Dupont » et « JEAN DUPONT » : réidentification exacte de chacune", async () => {
    setGlinerDetector(fakeGliner());
    const text = JSON.stringify({ "Jean Dupont": 1, "JEAN DUPONT": 2, "Jean Dupont #3": 3 });
    const { masked, map } = await pseudonymizeMessages([text], { requireGliner: true });
    expect(masked[0]).not.toMatch(/dupont/iu);
    const back = JSON.parse(rehydrate(masked[0]!, map)) as Record<string, number>;
    expect(back).toEqual({ "Jean Dupont": 1, "JEAN DUPONT": 2, "Jean Dupont #3": 3 });
  });
});

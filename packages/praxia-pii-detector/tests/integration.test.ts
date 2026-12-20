// Test d'intégration RÉEL : charge le vrai modèle GLiNER depuis un dossier local
// (aucun téléchargement, aucun réseau) et fait une vraie inférence ONNX
// (onnxruntime-node, CPU).
//
// Activation : PRAXIA_GLINER_MODEL_DIR=/chemin/vers/gliner_multi_pii-v1 pnpm test
// Sans cette variable, le bloc est sauté et le signale.
import { afterAll, describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { splitWords } from "../src/gliner-span.js";
import {
  GlinerDetectorImpl,
  detect,
  detectSync,
  glinerReady,
  setGlinerDetector,
} from "../src/index.js";

const MODEL_DIR = process.env["PRAXIA_GLINER_MODEL_DIR"]?.trim() ?? "";
const SKIP_NOTICE =
  "[pii-detector integration] SAUTÉ : PRAXIA_GLINER_MODEL_DIR non défini (modèle GLiNER réel absent).";

const mb = (n: number): number => Math.round(n / 1024 / 1024);

// Rend le saut visible dans le rapport (un `describe.skipIf` seul est muet).
it.skipIf(MODEL_DIR !== "")("GLiNER réel SAUTÉ : PRAXIA_GLINER_MODEL_DIR non défini", () => {
  console.warn(SKIP_NOTICE);
});

describe.skipIf(!MODEL_DIR)("integration — GLiNER réel (modèle local vérifié)", () => {
  afterAll(() => setGlinerDetector(null));

  it("charge le modèle, détecte des noms FR, mesure RSS et latence", async () => {
    global.gc?.();
    const rssBefore = process.memoryUsage().rss;
    const det = new GlinerDetectorImpl({ modelDir: MODEL_DIR });
    const t0 = performance.now();
    await det.initialize();
    const loadMs = performance.now() - t0;
    const rssAfterLoad = process.memoryUsage().rss;
    setGlinerDetector(det);
    expect(glinerReady()).toBe(true);

    const text =
      "Maître Hortense Vaillancourt-Bérard représente Mme Sophie Durand contre la société " +
      "Boulangeries Lefèvre SARL (SIRET 73282932000074), joignable à sophie@durand.fr.";

    await detect(text, { requireGliner: true }); // 1er appel (warm-up)
    const t1 = performance.now();
    const { entities, redactedText, glinerRan } = await detect(text, { requireGliner: true });
    const detectMs = performance.now() - t1;
    const rssAfterDetect = process.memoryUsage().rss;

    console.info(
      `[pii-detector integration] RSS avant=${mb(rssBefore)} Mo, après chargement=${mb(rssAfterLoad)} Mo ` +
        `(+${mb(rssAfterLoad - rssBefore)} Mo), après détection=${mb(rssAfterDetect)} Mo ; ` +
        `chargement=${loadMs.toFixed(0)} ms ; détection (chaude, ${text.length} car.)=${detectMs.toFixed(0)} ms`,
    );
    console.info(
      "[pii-detector integration] entités GLiNER:",
      entities.filter((e) => e.method === "gliner").map((e) => `${e.type}:${e.value}`),
    );

    expect(glinerRan).toBe(true);
    const glinerPersons = entities.filter((e) => e.method === "gliner" && e.type === "person_name");
    expect(glinerPersons.length).toBeGreaterThan(0);
    expect(redactedText).not.toContain("Hortense");
    expect(redactedText).not.toContain("Vaillancourt");
    expect(redactedText).not.toContain("Sophie");
    expect(redactedText).not.toContain("73282932000074");
    expect(redactedText).not.toContain("sophie@durand.fr");
  }, 180_000);

  it("C1 : caractères de contrôle avant le nom ⇒ le nom est masqué (pas de décalage de spans)", async () => {
    const text =
      "Note \u0001 \u0001 \u0001 : rédige une lettre pour Maître Hortense Vaillancourt-Bérard.";
    const { entities, redactedText, glinerRan } = await detect(text, { requireGliner: true });
    expect(glinerRan).toBe(true);
    expect(redactedText).not.toContain("Hortense");
    expect(redactedText).not.toContain("Vaillancourt");
    expect(redactedText).not.toContain("Bérard");
    // le span masqué porte bien sur le nom, pas sur « une lettre pour »
    expect(redactedText).toContain("une lettre pour");
    const persons = entities.filter((e) => e.type === "person_name").map((e) => e.value);
    expect(persons.some((v) => v.includes("Hortense Vaillancourt-Bérard"))).toBe(true);
  }, 180_000);

  it("nom placé EXACTEMENT sur la frontière de la 1re fenêtre (mots max_len-1 et max_len)", async () => {
    const cfg = JSON.parse(readFileSync(join(MODEL_DIR, "gliner_config.json"), "utf8")) as {
      max_len: number;
    };
    const sentence = "Le contrat de bail commercial prévoit une clause résolutoire classique. ";
    const lead = "Le bailleur, M. "; // 5 mots : Le, bailleur, ",", M, "."
    const perSentence = splitWords(sentence).length;
    const target = cfg.max_len - 1; // dernier mot de la fenêtre 1
    const before = target - splitWords(lead).length;
    const filler = sentence.repeat(Math.floor(before / perSentence)) + "très ".repeat(before % perSentence);
    const text = `${filler}${lead}Gaspard Tremblay-Ouellet a délivré un commandement. ${sentence.repeat(40)}`;
    const words = splitWords(text);
    // garde-fou du test : « Gaspard » est le dernier mot de la fenêtre 1, le nom de famille le 1er hors fenêtre
    expect(words[target]?.text).toBe("Gaspard");
    expect(words[target + 1]?.text).toBe("Tremblay-Ouellet");
    const { redactedText, glinerRan } = await detect(text, { requireGliner: true });
    expect(glinerRan).toBe(true);
    expect(redactedText).not.toContain("Gaspard");
    expect(redactedText).not.toContain("Tremblay");
    expect(redactedText).not.toContain("Ouellet");
  }, 180_000);

  it("ne coupe pas un nom à cheval sur deux fenêtres pour un texte long", async () => {
    const filler = "Le contrat de bail commercial prévoit une clause résolutoire classique. ".repeat(60);
    const text = `${filler}Le bailleur, M. Gaspard Tremblay-Ouellet, a délivré un commandement. ${filler}`;
    const { redactedText, glinerRan } = await detect(text, { requireGliner: true });
    expect(glinerRan).toBe(true);
    expect(redactedText).not.toContain("Gaspard");
    expect(redactedText).not.toContain("Tremblay");
  }, 180_000);
});

// Smoke test toujours actif : confirme que `detectSync` marche sans réseau ni modèle.
describe("integration — smoke (regex only, sans GLiNER)", () => {
  it("processes a realistic legal text using regex only", () => {
    const text =
      "Aff. RG 23/01234. Demandeur : société immatriculée SIRET 73282932000074, " +
      "tél +33 1 42 86 12 34, email contact@cabinet-dupont.fr.";

    const { entities, redactedText } = detectSync(text);

    expect(entities.find((e) => e.type === "siret")).toBeDefined();
    expect(entities.find((e) => e.type === "phone")).toBeDefined();
    expect(entities.find((e) => e.type === "email")).toBeDefined();
    expect(entities.find((e) => e.type === "rg_number")).toBeDefined();

    expect(redactedText).toContain("[siret 1]");
    expect(redactedText).toContain("[email 1]");
    expect(redactedText).not.toContain("73282932000074");
    expect(redactedText).not.toContain("contact@cabinet-dupont.fr");
  });

  it("meets the <200ms/1000 chars perf budget on regex only (no GLiNER)", () => {
    // Construit ~1000 chars de texte juridique mixte
    const sample = (
      "Cabinet : SIRET 73282932000074, tél 01 42 86 12 34, contact@cabinet.fr. " +
      "Adversaire : SIREN 732 829 320, email partie@adv.com, RG 23/00123. "
    ).repeat(7);
    expect(sample.length).toBeGreaterThan(900);
    expect(sample.length).toBeLessThan(1200);

    const start = performance.now();
    const { entities } = detectSync(sample);
    const elapsed = performance.now() - start;

    expect(entities.length).toBeGreaterThan(0);
    // Budget conservateur : 200 ms par 1000 chars
    expect(elapsed).toBeLessThan(200);
  });
});

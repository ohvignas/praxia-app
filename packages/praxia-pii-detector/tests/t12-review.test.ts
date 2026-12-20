// T12, revue sécurité : modèle installé (I4) et cache des détections (I5). Données fictives.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createDetectionCache,
  decodeJsonTexts,
  glinerModelInstalled,
  pseudonymizeMessages,
  setGlinerDetector,
  type GlinerDetector,
  type GlinerManifest,
  type PiiEntity,
} from "../src/index.js";

afterEach(() => setGlinerDetector(null));

describe("glinerModelInstalled (I4)", () => {
  const manifest: GlinerManifest = {
    repo: "test/fake",
    revision: "0".repeat(40),
    modelFile: "onnx/model.onnx",
    files: [
      { path: "onnx/model.onnx", sha256: "0".repeat(64), size: 4 },
      { path: "tokenizer.json", sha256: "0".repeat(64), size: 2 },
    ],
  };

  it("faux pour un dossier absent, vide, ou un fichier de mauvaise taille ; vrai quand tout y est", () => {
    const dir = mkdtempSync(join(tmpdir(), "gliner-installed-"));
    try {
      expect(glinerModelInstalled(join(dir, "absent"), manifest)).toBe(false);
      mkdirSync(join(dir, "onnx"));
      expect(glinerModelInstalled(dir, manifest)).toBe(false); // dossier onnx vide (cas réel observé)
      writeFileSync(join(dir, "onnx/model.onnx"), "abcd");
      writeFileSync(join(dir, "tokenizer.json"), "abc");
      expect(glinerModelInstalled(dir, manifest)).toBe(false);
      writeFileSync(join(dir, "tokenizer.json"), "ab");
      expect(glinerModelInstalled(dir, manifest)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("cache des détections (I5)", () => {
  function counting(name: string): GlinerDetector & { calls: string[] } {
    const calls: string[] = [];
    return {
      calls,
      detect(text: string): Promise<PiiEntity[]> {
        calls.push(text);
        const i = text.indexOf(name);
        return Promise.resolve(
          i < 0 ? [] : [{ type: "person_name", method: "gliner", start: i, end: i + name.length, value: name, confidence: 0.99 }],
        );
      },
    };
  }

  it("un texte déjà analysé n'est pas repassé à GLiNER ; le masquage reste identique", async () => {
    const det = counting("Paul Lemarchand");
    setGlinerDetector(det);
    const cache = createDetectionCache();
    const history = ["Dossier de Paul Lemarchand.", "Bien noté."];
    const first = await pseudonymizeMessages(history, { requireGliner: true, cache });
    expect(det.calls).toEqual(["Dossier de Paul Lemarchand.\n\nBien noté."]); // un seul lot
    const second = await pseudonymizeMessages([...history, "Lemarchand a signé."], { requireGliner: true, cache });
    expect(det.calls).toHaveLength(2); // seul le nouveau message est analysé
    expect(det.calls[1]).toBe("Lemarchand a signé.");
    expect(second.masked[2]).not.toContain("Lemarchand");
    expect(Object.values(first.map)).toEqual(["Paul Lemarchand"]);
  });

  it("un échec du détecteur n'est jamais mis en cache", async () => {
    setGlinerDetector({ detect: () => Promise.reject(new Error("panne")) });
    const cache = createDetectionCache();
    await expect(pseudonymizeMessages(["Paul Lemarchand"], { requireGliner: true, cache })).rejects.toThrow();
    const det = counting("Paul Lemarchand");
    setGlinerDetector(det);
    await pseudonymizeMessages(["Paul Lemarchand"], { requireGliner: true, cache });
    expect(det.calls).toHaveLength(1);
  });

  it("borné : les entrées les plus anciennes sont évincées", async () => {
    const det = counting("x");
    setGlinerDetector(det);
    const cache = createDetectionCache({ maxEntries: 2 });
    await pseudonymizeMessages(["aaa1", "aaa2", "aaa3"], { requireGliner: true, cache });
    expect(cache.size?.()).toBe(2);
    await pseudonymizeMessages(["aaa3", "aaa1"], { requireGliner: true, cache });
    expect(det.calls).toEqual(["aaa1\n\naaa2\n\naaa3", "aaa1"]);
  });
});

describe("JSON sérialisé (relecture #376, B1)", () => {
  it("decodeJsonTexts : feuilles décodées (JSON imbriqué compris), reconstruction fidèle", () => {
    const texts = ["texte libre", JSON.stringify({ a: "x\ny", b: [1, JSON.stringify(["z"])] }), JSON.stringify("cha\nîne")];
    const d = decodeJsonTexts(texts);
    expect(d.leaves).toEqual(["texte libre", "a", "x\ny", "b", "z", "cha\nîne"]);
    expect(d.rebuild(d.leaves)).toEqual(texts);
  });

  it("une valeur après un saut de ligne dans un JSON est masquée (téléphone, nom)", async () => {
    setGlinerDetector({
      detect: (t: string) =>
        Promise.resolve(
          [...t.matchAll(/(?<!\p{L})Jean Dupont/gu)].map((m) => ({
            type: "person_name" as const,
            method: "gliner" as const,
            start: m.index,
            end: m.index + 11,
            value: "Jean Dupont",
            confidence: 0.99,
          })),
        ),
    });
    const out = JSON.stringify({ texte: "Pièce :\n06 12 34 56 78\nJean Dupont" });
    const { masked } = await pseudonymizeMessages([out], { requireGliner: true });
    expect(masked[0]!.replace(/\s/gu, "")).not.toContain("0612345678");
    expect(masked[0]).not.toContain("Dupont");
    expect(JSON.parse(masked[0]!)).toHaveProperty("texte");
  });
});

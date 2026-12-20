import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  GlinerDetectorImpl,
  detectWithRuntime,
  toPraxiaEntities,
  type GlinerRuntime,
} from "../src/gliner-detector.js";
import { splitWords, windowWords, type TokenEncoder } from "../src/gliner-span.js";
import { GlinerModelIntegrityError } from "../src/model-loader.js";

const { createSession } = vi.hoisted(() => ({ createSession: vi.fn() }));
vi.mock("onnxruntime-node", () => ({
  InferenceSession: { create: createSession },
  Tensor: class {},
}));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "praxia-gliner-det-"));
  createSession.mockReset();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("GlinerDetectorImpl", () => {
  it("n'est pas prêt avant le chargement et le constructeur ne fait aucune I/O", () => {
    const det = new GlinerDetectorImpl({ modelDir: join(dir, "nope") });
    expect(det.isReady()).toBe(false);
  });

  it("refuse de charger un modèle absent / non vérifié, sans jamais créer de session ONNX", async () => {
    const det = new GlinerDetectorImpl({ modelDir: dir });
    await expect(det.detect("Jean Dupont", 0.5)).rejects.toBeInstanceOf(
      GlinerModelIntegrityError,
    );
    expect(createSession).not.toHaveBeenCalled();
    expect(det.isReady()).toBe(false);
  });

  it("un échec de chargement n'est pas mis en cache : un nouvel essai relit le disque", async () => {
    const det = new GlinerDetectorImpl({ modelDir: dir });
    await expect(det.initialize()).rejects.toBeInstanceOf(GlinerModelIntegrityError);
    await expect(det.initialize()).rejects.toBeInstanceOf(GlinerModelIntegrityError);
  });
});

describe("toPraxiaEntities", () => {
  it("mappe les labels GLiNER vers les PiiType Praxia et ignore les labels inconnus", () => {
    const out = toPraxiaEntities([
      { text: "Jean Dupont", start: 0, end: 11, label: "person", score: 0.91 },
      { text: "ACME", start: 20, end: 24, label: "organization", score: 0.6 },
      { text: "Paris", start: 30, end: 35, label: "city", score: 0.88 },
    ]);
    expect(out).toEqual([
      {
        type: "person_name",
        method: "gliner",
        start: 0,
        end: 11,
        value: "Jean Dupont",
        confidence: 0.91,
      },
      {
        type: "organization",
        method: "gliner",
        start: 20,
        end: 24,
        value: "ACME",
        confidence: 0.6,
      },
    ]);
  });
});

// R3 (revue r2) : faux runtime, plusieurs fenêtres, caractères de contrôle aux
// frontières, fenêtre entièrement faite de contrôles, mots à 0 token.
describe("detectWithRuntime — fenêtres et mots à 0 token (R3)", () => {
  /** Faux encodeur : 1 id par mot (table), [] pour un mot fait de Cc/Cf. */
  function fakeRuntime(maxWords: number) {
    const idToWord = new Map<number, string>();
    const wordToId = new Map<string, number>();
    const encoder: TokenEncoder = {
      clsId: 1,
      sepId: 2,
      encodeWord: (w) => {
        if (/^[\p{Cc}\p{Cf}]+$/u.test(w)) return [];
        let id = wordToId.get(w);
        if (id === undefined) {
          id = 100 + wordToId.size;
          wordToId.set(w, id);
          idToWord.set(id, w);
        }
        return [id];
      },
    };
    const maxWidth = 3;
    const calls: number[] = [];
    const rt: GlinerRuntime = {
      encoder,
      maxWidth,
      maxWords,
      run(input) {
        calls.push(input.textLength);
        // Mots vus par le modèle, dans l'ordre (positions où words_mask > 0).
        const seen = input.inputIds
          .filter((_, k) => (input.wordsMask[k] ?? 0) > 0)
          .map((id) => idToWord.get(id) ?? "");
        expect(seen).toHaveLength(input.textLength);
        const logits = new Float32Array(input.textLength * maxWidth * 1).fill(-10);
        seen.forEach((w, i) => {
          const next = seen[i + 1];
          if (
            (w === "Hortense" && (next === "Dupont" || next === "Vaillancourt")) ||
            (w === "Jean" && next === "Martin")
          ) {
            logits[i * maxWidth + 1] = 5; // span (i, i+1), label 0
          }
        });
        return Promise.resolve(logits);
      },
    };
    return { rt, calls };
  }

  it("retrouve les noms aux bons offsets malgré les contrôles aux frontières et une fenêtre vide", async () => {
    const C = "\u0001";
    const text =
      `Note ${C} pour Hortense ${C} Dupont ${C} ${C} ${C} ${C} ${C} ${C} ${C} ${C} ` +
      `et ${C} Jean Martin fin .`;
    const { rt, calls } = fakeRuntime(6);
    const words = splitWords(text);
    const windows = windowWords(words.length, 6, 2);
    // garde-fous : ≥ 2 fenêtres, une fenêtre entièrement faite de contrôles,
    // et un contrôle de part et d'autre d'une frontière.
    expect(windows.length).toBeGreaterThanOrEqual(2);
    expect(windows.some(({ from, to }) => words.slice(from, to).every((w) => w.text === C))).toBe(true);
    expect(
      windows.slice(1).some(({ from }) => words[from - 1]?.text === C && words[from]?.text === C),
    ).toBe(true);

    const entities = await detectWithRuntime(text, rt, ["person"], 0.5, 2);
    const names = entities.map((e) => text.slice(e.start, e.end));
    expect(names).toEqual([`Hortense ${C} Dupont`, "Jean Martin"]);
    for (const e of entities) expect(e.value).toBe(text.slice(e.start, e.end));
    // la fenêtre faite de contrôles n'est jamais envoyée au modèle
    expect(calls.every((n) => n > 0)).toBe(true);
  });

  it("R5 — un caractère de format (U+00AD, U+200B, U+2060) ne coupe pas un nom ; offsets d'origine conservés", async () => {
    const { rt } = fakeRuntime(384);
    const text = "Lettre pour Hor\u00ADtense Vaillan\u2060court\uFEFF demain.";
    const entities = await detectWithRuntime(text, rt, ["person"], 0.5, 32);
    expect(entities).toHaveLength(1);
    const e = entities[0]!;
    expect(e.value).toBe(text.slice(e.start, e.end));
    expect(e.value).toBe("Hor\u00ADtense Vaillan\u2060court");
  });

  it("B2 — U+200B entre deux mots les sépare (« Jean\\u200BMartin » = deux mots, nom détecté)", async () => {
    const { rt } = fakeRuntime(384);
    const text = "Courrier de Jean\u200BMartin reçu.";
    const entities = await detectWithRuntime(text, rt, ["person"], 0.5, 32);
    expect(entities.map((e) => e.value)).toEqual(["Jean\u200BMartin"]);
    expect(text.slice(entities[0]!.start, entities[0]!.end)).toBe("Jean\u200BMartin");
  });

  it("Cf en tout début de texte et emoji composé avant le nom : offsets d'origine conservés", async () => {
    const { rt } = fakeRuntime(384);
    for (const text of [
      "\uFEFF\u00ADHortense Dupont arrive.",
      "👩\u200D⚖️ Hortense Dupont plaide.",
      "😀Hortense Dupont😀",
    ]) {
      const entities = await detectWithRuntime(text, rt, ["person"], 0.5, 32);
      expect(entities).toHaveLength(1);
      const e = entities[0]!;
      expect(text.slice(e.start, e.end)).toBe("Hortense Dupont");
      expect(e.value).toBe("Hortense Dupont");
    }
  });
});

describe("organizationsYield : une société n'écarte plus la personne qu'elle chevauche", () => {
  const labels = ["person", "organization", "company"];
  /** Sociétés au score haut et personne au score bas sur « Durand » ; `windows[k]` = spans [mot, largeur, label, logit] de la k-ième fenêtre. */
  const detectorWith = (maxWords: number, windows: [number, number, number, number][][]) => {
    let call = 0;
    const runtime: GlinerRuntime = {
      encoder: { clsId: 1, sepId: 2, encodeWord: (w) => [100 + w.length] },
      maxWidth: 2,
      maxWords,
      run(input) {
        const logits = new Float32Array(input.textLength * 2 * labels.length).fill(-10);
        for (const [word, width, label, v] of windows[call++ % windows.length] ?? []) logits[(word * 2 + width) * labels.length + label] = v;
        return Promise.resolve(logits);
      },
    };
    const det = new GlinerDetectorImpl({ modelDir: dir, entities: labels });
    Object.assign(det, { runtime });
    return { runtime, det };
  };
  const types = (found: { type: string; value: string }[]) => found.map((e) => [e.type, e.value]);

  it.each([1, 2])("même fenêtre, label de société n° %s", async (company) => {
    const { det } = detectorWith(384, [[[1, 1, company, 5], [2, 0, 0, 1]]]);
    expect(types(await det.detect("le cabinet Durand", 0.5))).toEqual([["organization", "cabinet Durand"]]);
    expect(types(await det.detect("le cabinet Durand", 0.5, { organizationsYield: true }))).toEqual([["person_name", "Durand"]]);
  });

  it("deux fenêtres : la société vue dans l'une, la personne dans l'autre", async () => {
    // Fenêtres de 3 mots qui se recouvrent de 2 : « le cabinet Durand », puis « cabinet Durand plaide ».
    const { runtime } = detectorWith(3, [[[1, 1, 1, 5]], [[1, 0, 0, 1]]]);
    const run = (yielding?: ReadonlySet<string>) => detectWithRuntime("le cabinet Durand plaide", runtime, labels, 0.5, 2, yielding);
    expect(types(await run())).toEqual([["organization", "cabinet Durand"]]);
    expect(types(await run(new Set(["organization"])))).toEqual([["person_name", "Durand"]]);
  });
});

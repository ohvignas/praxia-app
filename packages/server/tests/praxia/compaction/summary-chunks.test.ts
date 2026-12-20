import { describe, expect, it } from "vitest";
import { countGlinerWindows, createDetectionCache, PII_MASKING_TIMEOUT_MAX_MS } from "@praxia/pii-detector";
import { MAX_MASKING_WINDOWS, maskedWords, maxMaskedWords, takeChunk, UnsplittableTextError } from "../../../src/api/v1/praxia/agent/compaction/summary-chunks.js";
import { ensureFactsPreserved } from "../../../src/api/v1/praxia/agent/compaction/fact-guard.js";
import { coreMessageTexts } from "../../../src/api/v1/praxia/agent/compaction/message-text.js";

const limits = (maxChars: number, maxWords = Infinity) => ({ maxChars, maxWords, wordsOf: (t: string) => maskedWords([t]) });
const unit = (content: string, message = 0) => ({ message, role: "user", content });

describe("plafond du masquage", () => {
  it("120 s = 36 fenêtres ; le nombre de mots permis les remplit sans les dépasser", () => {
    expect(PII_MASKING_TIMEOUT_MAX_MS).toBe(120_000);
    expect(MAX_MASKING_WINDOWS).toBe(36);
    expect(countGlinerWindows("a ".repeat(maxMaskedWords()))).toBe(36);
    expect(countGlinerWindows("a ".repeat(maxMaskedWords() + 1))).toBe(37);
  });

  it("un texte déjà en cache ne compte pas", () => {
    const cache = createDetectionCache();
    expect(maskedWords(["un deux trois", "quatre"], cache)).toBe(4);
    cache.set("un deux trois", { entities: [], redactedText: "un deux trois", glinerRan: true });
    expect(maskedWords(["un deux trois", "quatre"], cache)).toBe(1);
  });
});

describe("takeChunk", () => {
  const all = (text: string, l: ReturnType<typeof limits>): string[] => {
    const units = [unit(text)];
    const out: string[] = [];
    for (let cursor = { unit: 0, offset: 0 }; cursor.unit < units.length; ) {
      const chunk = takeChunk(units, cursor, l);
      out.push(...chunk.pieces.map((p) => p.content));
      cursor = chunk.next;
    }
    return out;
  };

  it("message entier gardé d'un seul tenant : il ouvre le morceau suivant plutôt que d'être coupé", () => {
    const units = [unit("a".repeat(60), 0), unit("b".repeat(60), 1)];
    const first = takeChunk(units, { unit: 0, offset: 0 }, limits(100));
    expect(first.pieces.map((p) => p.content)).toEqual(["a".repeat(60)]);
    expect(first.next).toEqual({ unit: 1, offset: 0 });
  });

  it("limite en mots respectée, texte reconstitué à l'identique", () => {
    const text = "Le bailleur conteste la somme demandée. ".repeat(200);
    const pieces = all(text, limits(1_000_000, 300));
    expect(pieces.length).toBeGreaterThan(3);
    expect(pieces.join("")).toBe(text);
    for (const p of pieces) expect(maskedWords([p])).toBeLessThanOrEqual(300);
  });

  it("jamais de coupe après « M. », « Mlle. » ou une initiale", () => {
    const text = "La cour a entendu M. Paul Lemarchand puis Mlle. Jeanne Dubreuil et J. Morvan en audience. ".repeat(50);
    for (let size = 150; size < 400; size += 7) {
      const pieces = all(text, limits(size));
      expect(pieces.join("")).toBe(text);
      for (const p of pieces) expect(p.trimEnd()).not.toMatch(/(?:M\.|Mlle\.|J\.|Paul|Jeanne)$/);
    }
  });

  it("sans phrase ni ligne : entre deux mots en minuscules ; sinon refus", () => {
    const pieces = all("selon Paul Lemarchand le bail court encore ".repeat(30), limits(120));
    for (const p of pieces.slice(0, -1)) expect(p).toMatch(/\p{Ll}{2} $/u);
    expect(pieces.join("|")).not.toMatch(/Paul \||Paul\|/);
    expect(() => all("X9".repeat(500), limits(120))).toThrow(UnsplittableTextError);
  });
});

describe("résumé borné", () => {
  it("les faits sans place sont comptés, jamais omis en silence", () => {
    const source = Array.from({ length: 200 }, (_, i) => `somme de ${1000 + i} euros ;`).join(" ");
    const out = ensureFactsPreserved("Résumé.", [source], 600);
    expect(out.length).toBeLessThanOrEqual(600);
    const kept = out.match(/^- /gm)?.length ?? 0;
    expect(out).toContain(`(${200 - kept} autres montants, dates ou références non repris`);
  });

  it("résumé trop long : coupé à une ligne, et dit", () => {
    const out = ensureFactsPreserved("Une ligne de résumé.\n".repeat(100), [], 500);
    expect(out.length).toBeLessThanOrEqual(500);
    expect(out).toContain("Résumé coupé");
  });
});

describe("coreMessageTexts : textes tels qu'envoyés au modèle", () => {
  const parts = [{ type: "text", text: "Bonjour " }, { type: "text", text: "Maître" }];
  it("utilisateur : séparés ; assistant : collés ; outil : extrait", () => {
    expect(coreMessageTexts({ role: "user", content: parts })).toEqual(["Bonjour ", "Maître"]);
    expect(coreMessageTexts({ role: "assistant", content: parts })).toEqual(["Bonjour Maître"]);
    expect(coreMessageTexts({ role: "tool", content: [{ type: "tool-result", toolName: "x", output: { type: "text", value: "ok" } }] })).toEqual(["[outil x -> ok]"]);
    expect(coreMessageTexts({ role: "user", content: "brut" })).toEqual(["brut"]);
  });
});

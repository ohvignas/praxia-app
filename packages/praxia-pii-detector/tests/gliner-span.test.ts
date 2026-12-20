import { describe, expect, it } from "vitest";

import {
  GlinerDecodeError,
  decodeSpans,
  stripFormatChars,
  encodeGlinerInput,
  splitWords,
  windowWords,
  type TokenEncoder,
} from "../src/gliner-span.js";

/** Faux tokenizer : 1 id par caractère (code point), CLS=1, SEP=2. */
const fakeEncoder: TokenEncoder = {
  clsId: 1,
  sepId: 2,
  encodeWord: (w) => Array.from(w).map((c) => 1000 + (c.codePointAt(0) ?? 0)),
};

describe("splitWords", () => {
  it("garde les mots accentués et composés entiers (Unicode, comme le \\w Python)", () => {
    const text = "Maître Hortense Vaillancourt-Bérard.";
    const words = splitWords(text);
    expect(words.map((w) => w.text)).toEqual(["Maître", "Hortense", "Vaillancourt-Bérard", "."]);
    for (const w of words) expect(text.slice(w.start, w.end)).toBe(w.text);
  });

  it("retourne [] sur un texte vide ou blanc", () => {
    expect(splitWords("   ")).toEqual([]);
  });
});

describe("windowWords", () => {
  it("une seule fenêtre quand le texte est court", () => {
    expect(windowWords(10, 384, 32)).toEqual([{ from: 0, to: 10 }]);
  });

  it("fenêtres chevauchantes qui couvrent tout le texte", () => {
    const w = windowWords(100, 40, 10);
    expect(w[0]).toEqual({ from: 0, to: 40 });
    expect(w[1]).toEqual({ from: 30, to: 70 });
    expect(w.at(-1)?.to).toBe(100);
  });
});

describe("encodeGlinerInput", () => {
  it("construit le prompt <<ENT>> label … <<SEP>> puis les mots, words_mask sur le 1er sous-token", () => {
    const enc = encodeGlinerInput(["ab", "c"], ["p"], fakeEncoder, 2);
    // [CLS] <<ENT>>(7 chars) p <<SEP>>(7 chars) a b c [SEP]
    const prompt = 7 + 1 + 7;
    expect(enc.inputIds[0]).toBe(1);
    expect(enc.inputIds.at(-1)).toBe(2);
    expect(enc.inputIds).toHaveLength(1 + prompt + 3 + 1);
    expect(enc.attentionMask.every((v) => v === 1)).toBe(true);
    // Le prompt n'est jamais marqué ; mot 1 = "ab" (1er sous-token seulement), mot 2 = "c".
    expect(enc.wordsMask.slice(0, 1 + prompt).every((v) => v === 0)).toBe(true);
    expect(enc.wordsMask.slice(1 + prompt)).toEqual([1, 0, 2, 0]);
    expect(enc.textLength).toBe(2);
  });

  it("énumère les spans (start, end) bornés par max_width avec leur masque", () => {
    const enc = encodeGlinerInput(["a", "b", "c"], ["p"], fakeEncoder, 2);
    expect(enc.numSpans).toBe(6);
    expect(Array.from(enc.spanIdx)).toEqual([0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 2]);
    // Le dernier span (2, 2+1) déborde : masqué.
    expect(enc.spanMask).toEqual([true, true, true, true, true, false]);
  });
});

describe("decodeSpans", () => {
  const text = "Maître Hortense Vaillancourt-Bérard écrit.";
  const words = splitWords(text); // 5 mots : Maître, Hortense, Vaillancourt-Bérard, écrit, .
  const labels = ["person", "organization"];
  const maxWidth = 3;
  const logitAt = (start: number, width: number, cls: number): number =>
    (start * maxWidth + width) * labels.length + cls;

  it("décode les logits [L, max_width, C] en spans texte (offsets caractères)", () => {
    const logits = new Float32Array(words.length * maxWidth * labels.length).fill(-10);
    logits[logitAt(1, 1, 0)] = 4; // "Hortense Vaillancourt-Bérard" → person
    const spans = decodeSpans(logits, words, text, labels, maxWidth, 0.5);
    expect(spans).toHaveLength(1);
    expect(spans[0]).toMatchObject({ label: "person", text: "Hortense Vaillancourt-Bérard" });
    expect(text.slice(spans[0]!.start, spans[0]!.end)).toBe("Hortense Vaillancourt-Bérard");
    expect(spans[0]!.score).toBeCloseTo(1 / (1 + Math.exp(-4)));
  });

  it("applique le seuil et garde le meilleur span parmi les chevauchants (flat NER)", () => {
    const logits = new Float32Array(words.length * maxWidth * labels.length).fill(-10);
    logits[logitAt(1, 1, 0)] = 3; // Hortense Vaillancourt-Bérard
    logits[logitAt(2, 0, 1)] = 1; // Vaillancourt-Bérard (organization), chevauche → rejeté
    logits[logitAt(3, 0, 0)] = -0.1; // sous le seuil 0.5
    const spans = decodeSpans(logits, words, text, labels, maxWidth, 0.5);
    expect(spans.map((s) => s.text)).toEqual(["Hortense Vaillancourt-Bérard"]);
  });

  it("ignore les spans qui débordent la fin du texte", () => {
    const logits = new Float32Array(words.length * maxWidth * labels.length).fill(-10);
    logits[logitAt(4, 2, 0)] = 5; // start=4, end=6 > 4 → hors texte
    expect(decodeSpans(logits, words, text, labels, maxWidth, 0.5)).toEqual([]);
  });
});

// C1 (revue r1) : un caractère de contrôle est un « mot » pour splitWords (\S)
// mais le tokenizer DeBERTa l'encode en 0 token. Sans correction, words_mask
// saute l'indice alors que text_lengths compte le mot ⇒ spans décalés.
describe("mots à 0 token (caractères de contrôle) — C1", () => {
  /** Faux encodeur : 1 id par caractère, sauf les Cc/Cf qui donnent []. */
  const ctrlEncoder: TokenEncoder = {
    clsId: 1,
    sepId: 2,
    encodeWord: (w) =>
      /^[\p{Cc}\p{Cf}]+$/u.test(w) ? [] : Array.from(w).map((c) => 1000 + (c.codePointAt(0) ?? 0)),
  };

  it("ne garde que les mots qui produisent au moins un token, avec la table indice modèle → mot", () => {
    const enc = encodeGlinerInput(["Note", "\u0001", "\u0001", "pour", "Hortense"], ["p"], ctrlEncoder, 2);
    expect(enc.textLength).toBe(3);
    expect(enc.wordIndices).toEqual([0, 3, 4]);
    // invariant : words_mask numérote exactement 1..textLength
    expect(Math.max(...enc.wordsMask)).toBe(enc.textLength);
    // spans énumérés sur les seuls mots gardés
    expect(enc.numSpans).toBe(3 * 2);
  });

  it("décode les spans sur les vrais mots malgré les caractères de contrôle (offsets corrects)", () => {
    const text = "Note \u0001 \u0001 \u0001 : pour Hortense Dupont.";
    const words = splitWords(text);
    const enc = encodeGlinerInput(words.map((w) => w.text), ["person"], ctrlEncoder, 3);
    // mots gardés : Note, :, pour, Hortense, Dupont, .  ⇒ Hortense = indice modèle 3
    expect(enc.textLength).toBe(6);
    const logits = new Float32Array(enc.textLength * 3).fill(-10);
    logits[3 * 3 + 1] = 5; // (start=3, width=1) ⇒ Hortense Dupont
    const spans = decodeSpans(logits, words, text, ["person"], 3, 0.5, enc.wordIndices);
    expect(spans.map((s) => s.text)).toEqual(["Hortense Dupont"]);
  });

  it("lève GlinerDecodeError si la taille des logits ne correspond pas au nombre de mots", () => {
    const text = "Jean Dupont écrit.";
    const words = splitWords(text);
    const logits = new Float32Array((words.length + 1) * 2).fill(-10);
    expect(() => decodeSpans(logits, words, text, ["person"], 2, 0.5)).toThrow(GlinerDecodeError);
  });

  it("GlinerDecodeError ne recopie jamais le texte analysé", () => {
    const text = "Hortense Vaillancourt";
    const words = splitWords(text);
    try {
      decodeSpans(new Float32Array(1), words, text, ["person"], 2, 0.5);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GlinerDecodeError);
      expect(String((err as Error).message)).not.toContain("Hortense");
    }
  });
});

describe("stripFormatChars — R5", () => {
  it("retire les caractères Cf et garde la table d'offsets vers le texte d'origine", () => {
    const text = "A\u00ADB\u2060C😀\uFEFFD";
    const { text: clean, toOriginal } = stripFormatChars(text);
    expect(clean).toBe("ABC😀D");
    expect(toOriginal).toHaveLength(clean.length + 1);
    for (let i = 0; i < clean.length; i++) expect(text[toOriginal[i]!]).toBe(clean[i]);
    expect(toOriginal[clean.length]).toBe(text.length);
  });

  it("B2 — U+200B est un séparateur : remplacé par une espace (pas retiré), offsets 1:1", () => {
    const text = "M.\u200BDupont et Jean\u200BDupont";
    const { text: clean, toOriginal } = stripFormatChars(text);
    expect(clean).toBe("M. Dupont et Jean Dupont");
    expect(toOriginal).toEqual([...Array(text.length + 1).keys()]);
  });

  it("texte sans Cf : identité", () => {
    const { text: clean, toOriginal } = stripFormatChars("Jean Dupont");
    expect(clean).toBe("Jean Dupont");
    expect(toOriginal).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});

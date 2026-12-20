import { describe, expect, it } from "vitest";

import { DOCUMENT_TEXT_MAX_CHARS, documentPage } from "../src/v1.js";

describe("documentPage", () => {
  it("texte court : une seule page", () => {
    expect(documentPage("abc")).toEqual({ text: "abc", truncated: false, nextOffset: null });
  });
  it("texte long : pages enchaînées sans perte, coupées sur un blanc, jamais au milieu d'un mot", () => {
    const full = Array.from({ length: 9000 }, (_, i) => `mot${i}`).join(" ");
    let offset = 0;
    let joined = "";
    let pages = 0;
    for (;;) {
      const p = documentPage(full, offset);
      expect(p.text.length).toBeLessThanOrEqual(DOCUMENT_TEXT_MAX_CHARS);
      if (p.nextOffset !== null) expect(p.text.endsWith(" ")).toBe(true);
      joined += p.text;
      pages++;
      if (p.nextOffset === null) break;
      expect(p.truncated).toBe(true);
      offset = p.nextOffset;
    }
    expect(joined).toBe(full);
    expect(pages).toBeGreaterThan(1);
  });
  it("offset au-delà du texte : page vide, fin", () => {
    expect(documentPage("abc", 50)).toEqual({ text: "", truncated: false, nextOffset: null });
  });
  it("texte sans blanc : coupe à la limite, jamais au milieu d'une paire de substitution", () => {
    const full = "a".repeat(DOCUMENT_TEXT_MAX_CHARS - 1) + "😀" + "b".repeat(10);
    const p1 = documentPage(full);
    expect(p1.text.length).toBe(DOCUMENT_TEXT_MAX_CHARS - 1);
    const p2 = documentPage(full, p1.nextOffset!);
    expect(p1.text + p2.text).toBe(full);
    expect(p2.text.startsWith("😀")).toBe(true);
    expect(documentPage(full, DOCUMENT_TEXT_MAX_CHARS).text.startsWith("😀")).toBe(true);
  });
});

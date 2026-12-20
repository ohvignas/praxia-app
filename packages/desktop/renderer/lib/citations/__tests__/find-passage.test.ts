import { describe, it, expect } from "vitest";
import { cleanPassage, findPassage } from "../find-passage";

describe("findPassage", () => {
  it("retrouve un extrait aux espaces et à la casse près", () => {
    const content = "pour les   faits suivants :\n1. Le 8";
    const r = findPassage(content, "Pour les faits suivants");
    expect(r).toEqual({ start: 0, end: 25 });
    expect(content.slice(r!.start, r!.end)).toBe("pour les   faits suivants");
  });
  it("renvoie null si absent ou vide", () => {
    expect(findPassage("abc", "xyz")).toBeNull();
    expect(findPassage("abc", "   ")).toBeNull();
  });
  it("traverse le Markdown, les titres et la ponctuation du source", () => {
    const content = "## Attestation\n\nJe soussigné, **Paul Leroy**, certifie que…";
    const r = findPassage(content, "Attestation Je soussigné, Paul Leroy, certifie");
    expect(r).not.toBeNull();
    expect(content.slice(r!.start, r!.end)).toContain("Paul Leroy");
  });
  it("accepte un mot coupé en début d'extrait", () => {
    const content = "## Attestation\n\nJe soussigné, **Paul Leroy**, certifie que…";
    const r = findPassage(content, "gné, Paul Leroy certifie");
    expect(r).not.toBeNull();
    expect(content.slice(r!.start, r!.end)).toContain("Paul Leroy");
  });
  it("retombe sur les premiers mots quand la fin de l'extrait diverge", () => {
    const content = "Le salarié demande une indemnité de licenciement au titre de l'article L1234-9.";
    const r = findPassage(content, "demande une indemnité de licenciement au titre XXX divergent ailleurs encore plus");
    expect(r).not.toBeNull();
    expect(content.slice(r!.start, r!.end).startsWith("demande une indemnité")).toBe(true);
  });
});

describe("findPassage : robustesse", () => {
  const base = "Je soussigné, Paul Leroy, certifie que ceci est exact.";
  it("trouve un contenu NFD avec un passage NFC, et inversement", () => {
    const nfd = base.normalize("NFD");
    const nfc = base.normalize("NFC");
    const a = findPassage(nfd, "soussigné Paul Leroy certifie");
    expect(a).not.toBeNull();
    expect(nfd.slice(a!.start, a!.end)).toBe("soussigné, Paul Leroy, certifie".normalize("NFD"));
    const b = findPassage(nfc, "soussigné Paul Leroy certifie".normalize("NFD"));
    expect(b).not.toBeNull();
    expect(nfc.slice(b!.start, b!.end)).toBe("soussigné, Paul Leroy, certifie");
  });
  it("refuse un repli dont la fenêtre apparaît deux fois", () => {
    const content = "Le salarié demande une indemnité de licenciement. Plus loin : le salarié demande une indemnité de licenciement encore.";
    expect(findPassage(content, "Le salarié demande une indemnité de licenciement au titre XXX divergent ailleurs")).toBeNull();
  });
  it("un passage de moins de 4 mots exige des mots entiers", () => {
    expect(findPassage(base, "gné")).toBeNull();
    const r = findPassage(base, "Paul Leroy");
    expect(base.slice(r!.start, r!.end)).toBe("Paul Leroy");
    expect(findPassage("Paul Leroy et Paul Leroy", "Paul Leroy")).toBeNull();
  });
  it("garde des offsets exacts avec « İ »", () => {
    const content = "İstanbul est citée ici, avec Paul Leroy.";
    const r = findPassage(content, "avec Paul Leroy");
    expect(content.slice(r!.start, r!.end)).toBe("avec Paul Leroy");
    const r2 = findPassage(content, "İstanbul est citée");
    expect(content.slice(r2!.start, r2!.end)).toBe("İstanbul est citée");
  });
});

describe("cleanPassage", () => {
  it("retire le Markdown, les retours à la ligne et les ellipses", () => {
    expect(cleanPassage("## Attestation\n\nJe **soussigné** | _Paul_ > Leroy…")).toBe("Attestation Je soussigné Paul Leroy");
  });
  it("garde 12 mots au plus", () => {
    const out = cleanPassage("un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze");
    expect(out.split(" ")).toHaveLength(12);
  });
  it("retire le premier mot après une ellipse de tête et le dernier mot coupé à 80 caractères", () => {
    expect(cleanPassage("…gné Paul Leroy certifie")).toBe("Paul Leroy certifie");
    const long = "aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll mmmm nnnn oooo pppp qqqq rrrrrrrrrr";
    const out = cleanPassage(long);
    expect(out.length).toBeLessThanOrEqual(80);
    expect(long.startsWith(out)).toBe(true);
  });
});

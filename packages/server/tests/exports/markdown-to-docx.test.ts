import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import { markdownToDocx, type DocxHeader } from "../../src/exports/markdown-to-docx.js";

const HEADER: DocxHeader = {
  cabinetName: "Cabinet Test",
  caseReference: "DUP-2026-001",
  court: "Conseil de prud'hommes de Lyon",
  clientName: "Jean Martin",
  clientRole: "demandeur",
  opposingParty: "Société Exemple SAS",
  opposingCounsel: "Me Durand",
  title: "Conclusions",
};

async function xmlOf(buffer: Buffer, part = "word/document.xml"): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file(part);
  if (!file) throw new Error(`${part} manquant`);
  return file.async("string");
}

describe("markdownToDocx", () => {
  it("produit un .docx avec titre, gras et citation de pièce numérotée", async () => {
    const buf = await markdownToDocx({
      markdown: "# I. RAPPEL DES FAITS\n\nLe salarié **a été licencié** [1].",
      header: HEADER,
      citationLabels: { 1: "Pièce n° 3" },
    });
    expect(buf.subarray(0, 2).toString()).toBe("PK");
    const xml = await xmlOf(buf);
    expect(xml).toContain("I. RAPPEL DES FAITS");
    expect(xml).toMatch(/<w:b\/>(?:(?!<\/w:r>).)*a été licencié/s);
    expect(xml).toContain("(Pièce n° 3)");
    expect(xml).not.toContain("[1]");
    expect(xml).not.toContain("**");
    expect(xml).toContain("Heading1");
  });

  it("citation sans pièce numérotée → [source à vérifier], jamais un numéro inventé", async () => {
    const buf = await markdownToDocx({
      markdown: "Le contrat prévoit un préavis [2] et [1].",
      header: HEADER,
      citationLabels: { 1: "Pièce n° 4" },
    });
    const xml = await xmlOf(buf);
    expect(xml).toContain("[source à vérifier]");
    expect(xml).toContain("(Pièce n° 4)");
    expect(xml).not.toContain("[2]");
  });

  it("garde le texte « à confirmer » du garde-fou", async () => {
    const buf = await markdownToDocx({
      markdown: "Article L. 1235-3 du Code du travail (à confirmer).",
      header: HEADER,
      citationLabels: {},
    });
    expect(await xmlOf(buf)).toContain("(à confirmer)");
  });

  it("en-tête : cabinet, juridiction, POUR / CONTRE, avocat adverse, référence", async () => {
    const buf = await markdownToDocx({ markdown: "Texte.", header: HEADER, citationLabels: {} });
    const xml = await xmlOf(buf);
    expect(xml).toContain("Cabinet Test");
    expect(xml).toContain("Conseil de prud&apos;hommes de Lyon");
    expect(xml).toContain("POUR : Jean Martin (demandeur)");
    expect(xml).toContain("CONTRE : Société Exemple SAS");
    expect(xml).toContain("Avocat adverse : Me Durand");
    expect(xml).toContain("Référence : DUP-2026-001");
  });

  it("n'écrit ni cabinet, ni avocat adverse, ni juridiction quand ils sont vides", async () => {
    const buf = await markdownToDocx({
      markdown: "Texte.",
      header: { ...HEADER, cabinetName: "", opposingCounsel: null, court: null, opposingParty: null, clientRole: null },
      citationLabels: {},
    });
    const xml = await xmlOf(buf);
    expect(xml).not.toContain("Avocat adverse");
    expect(xml).not.toContain("CONTRE");
    expect(xml).not.toContain("Cabinet Test");
    expect(xml).toContain("POUR : Jean Martin");
    expect(xml).not.toContain("POUR : Jean Martin (");
  });

  it("listes, italique, titres 2 et 3", async () => {
    const buf = await markdownToDocx({
      markdown: "## A\n\n### B\n\n- un\n- *deux*\n\n1. premier\n2. second",
      header: HEADER,
      citationLabels: {},
    });
    const xml = await xmlOf(buf);
    expect(xml).toContain("Heading2");
    expect(xml).toContain("Heading3");
    expect(xml).toContain("<w:i/>");
    expect(xml).toContain("<w:numPr>");
    expect(xml).toContain("premier");
  });

  it("I-3 : liste interrompue « 1. / paragraphe / 2. » → la seconde liste affiche 2", async () => {
    const buf = await markdownToDocx({
      markdown: "1. Premier moyen\n\nUn paragraphe entre les deux.\n\n2. Second moyen",
      header: HEADER,
      citationLabels: {},
    });
    const doc = await xmlOf(buf);
    const numbering = await xmlOf(buf, "word/numbering.xml");
    const numIdOf = (text: string) => {
      const para = [...doc.matchAll(/<w:p>(?:(?!<\/w:p>).)*<\/w:p>/gs)].map((m) => m[0]).find((p) => p.includes(text));
      return /<w:numId w:val="(\d+)"\/>/.exec(para ?? "")?.[1];
    };
    const startOf = (numId: string | undefined) => {
      const num = [...numbering.matchAll(/<w:num w:numId="(\d+)">(?:(?!<\/w:num>).)*<\/w:num>/gs)].find((m) => m[1] === numId)?.[0] ?? "";
      return /<w:lvlOverride w:ilvl="0">\s*<w:startOverride w:val="(\d+)"\/>/.exec(num)?.[1];
    };
    const first = numIdOf("Premier moyen");
    const second = numIdOf("Second moyen");
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
    expect(startOf(first)).toBe("1");
    expect(startOf(second)).toBe("2");
  });

  it("police Times New Roman 12, pied de page « Page X sur Y »", async () => {
    const buf = await markdownToDocx({ markdown: "Texte.", header: HEADER, citationLabels: {} });
    const styles = await xmlOf(buf, "word/styles.xml");
    expect(styles).toContain("Times New Roman");
    expect(styles).toContain('w:sz w:val="24"');
    const zip = await JSZip.loadAsync(buf);
    const footer = await zip.file(/word\/footer\d*\.xml/)[0]?.async("string");
    expect(footer).toContain("Page ");
    expect(footer).toContain(" sur ");
    expect(footer).toContain("PAGE");
    expect(footer).toContain("NUMPAGES");
  });

  describe("citations groupées et adjacentes", () => {
    const labels = { 1: "Pièce n° 1", 2: "Pièce n° 2", 3: "Pièce n° 3" };
    async function text(markdown: string, citationLabels: Record<number, string> = labels): Promise<string> {
      const xml = await xmlOf(await markdownToDocx({ markdown, header: HEADER, citationLabels }));
      return [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");
    }

    it("[1, 2], [1,2] et [1-3] sont résolus nombre par nombre, jamais en clair", async () => {
      const out = await text("A [1, 2]. B [1,2]. C [1-3].");
      expect(out).toContain("A (Pièces n° 1 et 2).");
      expect(out).toContain("B (Pièces n° 1 et 2).");
      expect(out).toContain("C (Pièces n° 1, 2 et 3).");
      expect(out).not.toMatch(/\[\d/);
    });

    it("nombre non résolu dans un groupe → [source à vérifier] à sa place", async () => {
      expect(await text("X [1, 9].")).toContain("X (Pièce n° 1 ; source à vérifier).");
      expect(await text("X [8, 9].")).toContain("X [source à vérifier].");
      expect(await text("X [2-4].")).toContain("X (Pièces n° 2 et 3 ; source à vérifier).");
    });

    it("citations adjacentes fusionnées en une parenthèse, dédoublonnées", async () => {
      expect(await text("A [2][1].")).toContain("A (Pièces n° 2 et 1).");
      expect(await text("A [1][2] [3].")).toContain("A (Pièces n° 1, 2 et 3).");
      expect(await text("A [1][1].")).toContain("A (Pièce n° 1).");
      expect(await text("A [2][9].")).toContain("A (Pièce n° 2 ; source à vérifier).");
      expect(await text("A [8][9].")).toContain("A [source à vérifier].");
    });

    it("une définition de lien « [1]: … » ne fait pas sortir « 1 » brut", async () => {
      const out = await text("Texte [1] et [2].\n\n[1]: contrat.pdf");
      expect(out).toContain("Texte (Pièce n° 1) et (Pièce n° 2)");
      expect(out).not.toMatch(/Texte 1/);
      expect(out).not.toMatch(/\[1\]/);
    });
  });
});

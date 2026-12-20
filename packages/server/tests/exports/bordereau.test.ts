import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import { buildBordereauMarkdown } from "../../src/exports/bordereau.js";
import { markdownToDocx, type DocxHeader } from "../../src/exports/markdown-to-docx.js";

const HEADER: DocxHeader = {
  cabinetName: "Cabinet Test",
  caseReference: "DUP-2026-001",
  court: null,
  clientName: "Jean Martin",
  clientRole: "demandeur",
  opposingParty: null,
  opposingCounsel: null,
  title: "",
};

function rows(markdown: string): string[] {
  return markdown.split("\n").filter((l) => l.startsWith("|")).slice(2);
}

describe("buildBordereauMarkdown", () => {
  it("titre et tableau « N° | Pièce » triés par numéro", () => {
    const md = buildBordereauMarkdown(
      [
        { pieceNumber: 2, pieceLabel: "Contrat de travail" },
        { pieceNumber: 1, pieceLabel: "Lettre de licenciement" },
        { pieceNumber: 3, pieceLabel: "Bulletins de paie" },
      ],
      HEADER,
    );
    expect(md).toContain("# BORDEREAU DE COMMUNICATION DE PIÈCES");
    expect(md).toContain("| N° | Pièce |");
    expect(rows(md)).toEqual([
      "| 1 | Lettre de licenciement |",
      "| 2 | Contrat de travail |",
      "| 3 | Bulletins de paie |",
    ]);
  });

  it("pièce sans numéro : après les numérotées, dans l'ordre reçu, sans numéro inventé", () => {
    const md = buildBordereauMarkdown(
      [
        { pieceLabel: "Ancienne A" },
        { pieceNumber: 2, pieceLabel: "Deux" },
        { pieceLabel: "Ancienne B" },
        { pieceNumber: 1, pieceLabel: "Un" },
      ],
      HEADER,
    );
    expect(rows(md)).toEqual([
      "| 1 | Un |",
      "| 2 | Deux |",
      "| — | Ancienne A |",
      "| — | Ancienne B |",
    ]);
  });

  it("libellé avec « | », retour à la ligne ou barre oblique inverse : le tableau reste intact", () => {
    const md = buildBordereauMarkdown(
      [
        { pieceNumber: 1, pieceLabel: "Courrier | recommandé" },
        { pieceNumber: 2, pieceLabel: "Ligne un\nligne deux" },
        { pieceNumber: 3, pieceLabel: "Chemin C:\\dossier\\" },
      ],
      HEADER,
    );
    const lines = rows(md);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("| 1 | Courrier \\| recommandé |");
    expect(lines[1]).toBe("| 2 | Ligne un ligne deux |");
    expect(lines[2]).toBe("| 3 | Chemin C:\\\\dossier\\\\ |");
  });

  it("le .docx contient un vrai tableau Word, le titre, aucune « source à vérifier »", async () => {
    const md = buildBordereauMarkdown(
      [
        { pieceNumber: 1, pieceLabel: "Courrier | recommandé" },
        { pieceNumber: 2, pieceLabel: "Annexe [2]" },
      ],
      HEADER,
    );
    const buf = await markdownToDocx({ markdown: md, header: HEADER, citationLabels: {}, resolveCitations: false });
    const zip = await JSZip.loadAsync(buf);
    const xml = (await zip.file("word/document.xml")?.async("string")) ?? "";
    expect(xml).toContain("<w:tbl>");
    expect(xml).toContain("<w:tblBorders>");
    expect(xml).toContain("BORDEREAU DE COMMUNICATION DE PIÈCES");
    expect(xml).toContain("Courrier | recommandé");
    expect(xml).toContain("Annexe [2]");
    expect(xml).not.toContain("source à vérifier");
  });
});

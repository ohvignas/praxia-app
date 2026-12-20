// Bordereau de communication de pièces : Markdown (titre + tableau GFM) rendu ensuite en Word.
import type { DocxHeader } from "./markdown-to-docx.js";

export interface BordereauPiece {
  /** Absent sur une pièce d'un ancien manifeste : jamais de numéro inventé. */
  pieceNumber?: number;
  pieceLabel: string;
}

/** Un libellé tient sur une cellule : barres, retours à la ligne et antislash ne cassent pas le tableau. */
function cell(label: string): string {
  return label.replace(/\s*[\r\n]+\s*/g, " ").trim().replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
}

export function buildBordereauMarkdown(pieces: BordereauPiece[], header: DocxHeader): string {
  const numbered = pieces
    .filter((p) => p.pieceNumber !== undefined)
    .sort((a, b) => (a.pieceNumber as number) - (b.pieceNumber as number));
  const unnumbered = pieces.filter((p) => p.pieceNumber === undefined);
  const lines = [...numbered, ...unnumbered].map(
    (p) => `| ${p.pieceNumber ?? "—"} | ${cell(p.pieceLabel)} |`,
  );
  return [
    "# BORDEREAU DE COMMUNICATION DE PIÈCES",
    "",
    `Pièces communiquées dans l'affaire ${header.caseReference}.`,
    "",
    "| N° | Pièce |",
    "| --- | --- |",
    ...lines,
    "",
  ].join("\n");
}

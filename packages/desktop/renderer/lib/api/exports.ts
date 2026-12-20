import { apiFetchBlob } from "./client";

export type ExportDocxBody =
  | { kind: "conclusions" }
  | { kind: "bordereau" }
  | { kind: "convention" }
  | { kind: "note_honoraires"; from: string; to: string; include_flat_fee?: boolean }
  | { kind: "free"; markdown: string; title?: string };

/** Génère le .docx d'une affaire côté serveur (conclusions enregistrées, bordereau de pièces, convention ou note d'honoraires, ou texte libre). */
export async function exportCaseDocx(
  caseId: string,
  body: ExportDocxBody,
): Promise<{ blob: Blob; filename: string }> {
  const { blob, filename } = await apiFetchBlob(`/v1/cases/${encodeURIComponent(caseId)}/exports/docx`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return { blob, filename: filename ?? `${body.kind}.docx` };
}

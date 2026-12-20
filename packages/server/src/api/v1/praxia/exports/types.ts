import { z } from "zod";

export const EXPORT_MARKDOWN_MAX = 500_000;

export const ExportDocxRequest = z.object({
  kind: z.enum(["conclusions", "free", "bordereau", "convention", "note_honoraires"]),
  markdown: z.string().max(EXPORT_MARKDOWN_MAX).optional(),
  title: z.string().trim().max(200).optional(),
  /** Période de la note d'honoraires, `YYYY-MM-DD` inclus (validée par le handler). */
  from: z.string().max(32).optional(),
  to: z.string().max(32).optional(),
  /** Note d'honoraires : inclure le forfait (absent → oui en forfait, non en mixte). */
  include_flat_fee: z.boolean().optional(),
});
export type ExportDocxRequestBody = z.input<typeof ExportDocxRequest>;

export const DOCX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Réponse binaire (hors JSON) : le routeur pose Content-Type et Content-Disposition. */
export interface ExportDocxFile {
  ok: true;
  status: 200;
  file: { data: Buffer; filename: string; contentType: string };
}

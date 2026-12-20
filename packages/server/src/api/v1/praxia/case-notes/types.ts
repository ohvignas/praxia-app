import { z } from "zod";
import { isRealIsoDate } from "../case-deadlines/types.js";

export const NOTE_TITLE_MAX = 200;
export const NOTE_BODY_MAX = 50_000;

const MetAt = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "met_at doit être une date YYYY-MM-DD")
  .refine(isRealIsoDate, "date inexistante");

export const CaseNoteCreateRequest = z.object({
  title: z.string().trim().min(1).max(NOTE_TITLE_MAX),
  body: z.string().max(NOTE_BODY_MAX).optional(),
  met_at: MetAt.nullable().optional(),
});

export const CaseNoteUpdateRequest = z
  .object({
    title: z.string().trim().min(1).max(NOTE_TITLE_MAX).optional(),
    body: z.string().max(NOTE_BODY_MAX).optional(),
    met_at: MetAt.nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "aucun champ à modifier");

export interface CaseNoteSummary {
  id: string;
  case_id: string;
  title: string;
  body: string;
  met_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CaseNoteListResponse {
  data: CaseNoteSummary[];
}

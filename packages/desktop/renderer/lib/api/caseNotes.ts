import { apiFetch } from "./client";

export interface CaseNote {
  id: string;
  case_id: string;
  title: string;
  body: string;
  /** Jour de l'entretien `YYYY-MM-DD`, ou null. */
  met_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CaseNoteListResponse {
  data: CaseNote[];
}

export interface CaseNoteInput {
  title: string;
  body?: string;
  met_at?: string | null;
}

export type CaseNotePatch = Partial<CaseNoteInput>;

export function listCaseNotes(caseId: string): Promise<CaseNoteListResponse> {
  return apiFetch<CaseNoteListResponse>(`/v1/cases/${caseId}/notes`);
}

export function createCaseNote(caseId: string, input: CaseNoteInput): Promise<CaseNote> {
  return apiFetch<CaseNote>(`/v1/cases/${caseId}/notes`, { method: "POST", body: JSON.stringify(input) });
}

export function updateCaseNote(caseId: string, noteId: string, patch: CaseNotePatch): Promise<CaseNote> {
  return apiFetch<CaseNote>(`/v1/cases/${caseId}/notes/${noteId}`, { method: "PATCH", body: JSON.stringify(patch) });
}

export function deleteCaseNote(caseId: string, noteId: string): Promise<{ deleted: boolean }> {
  return apiFetch<{ deleted: boolean }>(`/v1/cases/${caseId}/notes/${noteId}`, { method: "DELETE" });
}

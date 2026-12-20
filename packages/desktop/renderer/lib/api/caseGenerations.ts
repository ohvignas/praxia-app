import { apiFetch } from "./client";

export type CaseGenerationKind = "synthesis" | "strengths" | "financial" | "conclusions";

/** Référence de source conservée côté serveur (extrait ≤ 300 caractères). */
export interface CaseGenerationSource {
  n: number;
  type: "document" | "legal";
  label: string;
  documentId?: string;
  page?: string;
  url?: string;
  snippet: string;
}

export interface CaseGeneration {
  kind: CaseGenerationKind;
  content: string;
  sources: CaseGenerationSource[];
  generated_at: string;
  updated_at: string;
}

export function listCaseGenerations(caseId: string): Promise<{ data: CaseGeneration[] }> {
  return apiFetch<{ data: CaseGeneration[] }>(`/v1/cases/${encodeURIComponent(caseId)}/generations`);
}

export function putCaseGeneration(
  caseId: string,
  kind: CaseGenerationKind,
  body: { content: string; sources: CaseGenerationSource[]; generated_at: string },
): Promise<CaseGeneration> {
  return apiFetch<CaseGeneration>(`/v1/cases/${encodeURIComponent(caseId)}/generations/${kind}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

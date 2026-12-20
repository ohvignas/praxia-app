import { apiFetch } from "./client";

import type { DeadlineKind } from "../deadline-kinds";

export type { DeadlineKind };

export interface DeadlineSummary {
  id: string;
  cabinet_id: string;
  case_id: string;
  label: string;
  due_date: string;
  created_at: string;
  kind: DeadlineKind;
  source_document_id: string | null;
  source_excerpt: string | null;
  done_at: string | null;
}

/** Échéance de l'agenda : porte la référence, le client et la clôture éventuelle de son affaire. */
export interface AgendaDeadline extends DeadlineSummary {
  case_reference: string;
  client_name: string;
  /** Affaire clôturée : ses délais restent affichés, avec la mention « affaire clôturée ». */
  case_closed_at?: string | null;
}

export interface DeadlineListResponse {
  data: DeadlineSummary[];
}

export interface AgendaListResponse {
  data: AgendaDeadline[];
}

export interface DeadlinePatch {
  label?: string;
  due_date?: string;
  kind?: DeadlineKind;
  done?: boolean;
}

/** Origine d'une échéance proposée depuis une pièce. */
export interface DeadlineSource {
  source_document_id: string;
  source_excerpt: string;
}

/** Date trouvée dans une pièce : son extrait a été retrouvé dans la pièce par le serveur. */
export interface DeadlineSuggestion {
  date: string;
  kind: DeadlineKind;
  label: string;
  documentId: string;
  documentName: string;
  excerpt: string;
}

export interface DeadlineSuggestResponse {
  data: DeadlineSuggestion[];
}

export function listDeadlines(caseId: string): Promise<DeadlineListResponse> {
  return apiFetch<DeadlineListResponse>(`/v1/cases/${caseId}/deadlines`);
}

/** Échéances de toutes les affaires, de `from` à `to` (`YYYY-MM-DD`, 366 jours au plus). */
export function listAgenda(from: string, to: string): Promise<AgendaListResponse> {
  return apiFetch<AgendaListResponse>(`/v1/deadlines?from=${from}&to=${to}`);
}

/**
 * Échéances NON faites de toutes les affaires dont la date est passée (strictement avant `before`,
 * en pratique aujourd'hui), sans limite d'ancienneté.
 */
export function listOverdue(before: string): Promise<AgendaListResponse> {
  return apiFetch<AgendaListResponse>(`/v1/deadlines/overdue?before=${before}`);
}

export function createDeadline(
  caseId: string,
  label: string,
  due_date: string,
  kind?: DeadlineKind,
  source?: DeadlineSource,
): Promise<DeadlineSummary> {
  return apiFetch<DeadlineSummary>(`/v1/cases/${caseId}/deadlines`, {
    method: "POST",
    body: JSON.stringify({ label, due_date, ...(kind ? { kind } : {}), ...(source ?? {}) }),
  });
}

/** Lit les pièces de l'affaire et propose des échéances. N'enregistre rien. */
export function suggestDeadlines(caseId: string, signal?: AbortSignal): Promise<DeadlineSuggestResponse> {
  return apiFetch<DeadlineSuggestResponse>(`/v1/cases/${caseId}/deadlines/suggest`, {
    method: "POST",
    ...(signal ? { signal } : {}),
  });
}

export function updateDeadline(
  caseId: string,
  deadlineId: string,
  patch: DeadlinePatch,
): Promise<DeadlineSummary> {
  return apiFetch<DeadlineSummary>(`/v1/cases/${caseId}/deadlines/${deadlineId}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function deleteDeadline(caseId: string, deadlineId: string): Promise<void> {
  return apiFetch<void>(`/v1/cases/${caseId}/deadlines/${deadlineId}`, {
    method: "DELETE",
  });
}

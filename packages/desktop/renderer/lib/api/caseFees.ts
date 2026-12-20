import { apiFetch } from "./client";

export type FeeMode = "horaire" | "forfait" | "resultat" | "mixte";

export interface TimeEntry {
  id: string;
  case_id: string;
  /** Jour travaillé `YYYY-MM-DD`. */
  work_date: string;
  minutes: number;
  description: string;
  billable: boolean;
  created_at: string;
}

export interface TimeEntryInput {
  work_date: string;
  minutes: number;
  description?: string;
  billable?: boolean;
}

export interface FeeAgreement {
  case_id: string;
  mode: FeeMode;
  /** Taux horaire HT, en centimes d'euro. */
  hourly_rate_cents: number | null;
  /** Forfait HT, en centimes d'euro. */
  flat_fee_cents: number | null;
  success_fee_pct: number | null;
  vat_rate_pct: number | null;
  /** Date de signature `YYYY-MM-DD`. */
  signed_at: string | null;
  notes: string | null;
  updated_at: string;
}

export type FeeAgreementInput = Omit<FeeAgreement, "case_id" | "updated_at">;

export function listTimeEntries(caseId: string): Promise<{ data: TimeEntry[] }> {
  return apiFetch<{ data: TimeEntry[] }>(`/v1/cases/${caseId}/time-entries`);
}

export function createTimeEntry(caseId: string, input: TimeEntryInput): Promise<TimeEntry> {
  return apiFetch<TimeEntry>(`/v1/cases/${caseId}/time-entries`, { method: "POST", body: JSON.stringify(input) });
}

export function deleteTimeEntry(caseId: string, entryId: string): Promise<{ deleted: boolean }> {
  return apiFetch<{ deleted: boolean }>(`/v1/cases/${caseId}/time-entries/${entryId}`, { method: "DELETE" });
}

export function getFeeAgreement(caseId: string): Promise<{ data: FeeAgreement | null }> {
  return apiFetch<{ data: FeeAgreement | null }>(`/v1/cases/${caseId}/fee-agreement`);
}

export function putFeeAgreement(caseId: string, input: FeeAgreementInput): Promise<FeeAgreement> {
  return apiFetch<FeeAgreement>(`/v1/cases/${caseId}/fee-agreement`, { method: "PUT", body: JSON.stringify(input) });
}

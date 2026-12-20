import { z } from "zod";
import { isRealIsoDate } from "../case-deadlines/types.js";

export const TIME_DESCRIPTION_MAX = 500;
export const FEE_NOTES_MAX = 5_000;
/** Plafond d'un montant en centimes (1 000 000 €). */
export const FEE_CENTS_MAX = 100_000_000;
export const FEE_MODES = ["horaire", "forfait", "resultat", "mixte"] as const;

const IsoDay = (label: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${label} doit être une date YYYY-MM-DD`)
    .refine(isRealIsoDate, "date inexistante");

export const TimeEntryCreateRequest = z.object({
  work_date: IsoDay("work_date"),
  minutes: z.number().int().min(1).max(1440),
  description: z.string().trim().max(TIME_DESCRIPTION_MAX).optional(),
  billable: z.boolean().optional(),
});

const Cents = z.number().int().min(0).max(FEE_CENTS_MAX).nullable().optional();
const Pct = z.number().min(0).max(100).nullable().optional();

export const FeeAgreementPutRequest = z.object({
  mode: z.enum(FEE_MODES),
  hourly_rate_cents: Cents,
  flat_fee_cents: Cents,
  success_fee_pct: Pct,
  vat_rate_pct: Pct,
  signed_at: IsoDay("signed_at").nullable().optional(),
  notes: z.string().max(FEE_NOTES_MAX).nullable().optional(),
});

export interface TimeEntrySummary {
  id: string;
  case_id: string;
  work_date: string;
  minutes: number;
  description: string;
  billable: boolean;
  created_at: string;
}

export interface TimeEntryListResponse {
  data: TimeEntrySummary[];
}

export interface FeeAgreementSummary {
  case_id: string;
  mode: (typeof FEE_MODES)[number];
  hourly_rate_cents: number | null;
  flat_fee_cents: number | null;
  success_fee_pct: number | null;
  vat_rate_pct: number | null;
  signed_at: string | null;
  notes: string | null;
  updated_at: string;
}

export interface FeeAgreementResponse {
  data: FeeAgreementSummary | null;
}

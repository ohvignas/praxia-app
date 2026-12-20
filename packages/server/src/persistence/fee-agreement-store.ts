import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export type FeeMode = "horaire" | "forfait" | "resultat" | "mixte";

export interface FeeAgreement {
  case_id: string;
  cabinet_id: string;
  mode: FeeMode;
  /** Taux horaire HT, en centimes d'euro. */
  hourly_rate_cents: number | null;
  /** Forfait HT, en centimes d'euro. */
  flat_fee_cents: number | null;
  /** Honoraire de résultat, en pourcentage (0 à 100). */
  success_fee_pct: number | null;
  vat_rate_pct: number | null;
  /** Date de signature `YYYY-MM-DD`. */
  signed_at: string | null;
  notes: string | null;
  updated_at: string;
}

export type FeeAgreementInput = {
  cabinet_id: string;
  case_id: string;
  mode: FeeMode;
  hourly_rate_cents?: number | null | undefined;
  flat_fee_cents?: number | null | undefined;
  success_fee_pct?: number | null | undefined;
  vat_rate_pct?: number | null | undefined;
  signed_at?: string | null | undefined;
  notes?: string | null | undefined;
};

const COLUMNS =
  "case_id, cabinet_id, mode, hourly_rate_cents, flat_fee_cents, success_fee_pct, vat_rate_pct, signed_at, notes, updated_at";

export class SqlCipherFeeAgreementStore {
  constructor(private readonly db: DatabaseType) {}

  get(args: { cabinet_id: string; case_id: string }): FeeAgreement | null {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM fee_agreement WHERE cabinet_id = ? AND case_id = ?`)
      .get(args.cabinet_id, args.case_id) as FeeAgreement | undefined;
    return row ?? null;
  }

  /** Une seule convention par affaire : crée ou remplace entièrement. */
  upsert(input: FeeAgreementInput): FeeAgreement {
    const next: FeeAgreement = {
      case_id: input.case_id,
      cabinet_id: input.cabinet_id,
      mode: input.mode,
      hourly_rate_cents: input.hourly_rate_cents ?? null,
      flat_fee_cents: input.flat_fee_cents ?? null,
      success_fee_pct: input.success_fee_pct ?? null,
      vat_rate_pct: input.vat_rate_pct ?? null,
      signed_at: input.signed_at ?? null,
      notes: input.notes ?? null,
      updated_at: new Date().toISOString(),
    };
    this.db
      .prepare(
        `INSERT INTO fee_agreement (${COLUMNS}) VALUES (?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(case_id) DO UPDATE SET
           mode = excluded.mode, hourly_rate_cents = excluded.hourly_rate_cents,
           flat_fee_cents = excluded.flat_fee_cents, success_fee_pct = excluded.success_fee_pct,
           vat_rate_pct = excluded.vat_rate_pct, signed_at = excluded.signed_at,
           notes = excluded.notes, updated_at = excluded.updated_at`,
      )
      .run(
        next.case_id, next.cabinet_id, next.mode, next.hourly_rate_cents, next.flat_fee_cents,
        next.success_fee_pct, next.vat_rate_pct, next.signed_at, next.notes, next.updated_at,
      );
    return next;
  }
}

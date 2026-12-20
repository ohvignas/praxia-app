// Note d'honoraires : Markdown (titre + tableau GFM + totaux) rendu ensuite en Word. Montants en centimes.
import { formatDateFr } from "../api/v1/praxia/agent/format-date-fr.js";
import type { FeeAgreement, FeeMode } from "../persistence/fee-agreement-store.js";
import type { TimeEntry } from "../persistence/time-entry-store.js";
import type { DocxHeader } from "./markdown-to-docx.js";
import { plainText } from "./markdown-escape.js";

export const FEE_MODE_LABEL: Record<FeeMode, string> = {
  horaire: "Horaire",
  forfait: "Forfait",
  resultat: "Résultat",
  mixte: "Mixte",
};

export const FEE_NOTE_MESSAGES = {
  noAgreement: "Renseignez d'abord la convention d'honoraires.",
  successOnly: "La note d'un honoraire de résultat se rédige à part.",
  noRate: "Renseignez le taux horaire dans la convention.",
  noFlat: "Renseignez le forfait dans la convention.",
  noBillable: "Aucun temps facturable sur cette période.",
  flatExcluded: "Rien à facturer : le forfait est exclu de cette note.",
} as const;

/**
 * Le forfait figure-t-il sur cette note ? Choix de l'avocat, sinon : oui en mode forfait,
 * non en mode mixte (le forfait d'une convention mixte est souvent facturé une seule fois).
 */
export function flatFeeIncluded(mode: FeeMode, requested: boolean | undefined): boolean {
  return requested ?? mode === "forfait";
}

const EUR = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

/** 30000 → « 300,00 € » (fr-FR, espaces insécables). */
export function formatEurosFr(cents: number): string {
  return EUR.format(cents / 100);
}

/** 5.5 → « 5,5 % » (espace insécable avant le signe). */
export function formatPercentFr(pct: number): string {
  return `${String(pct).replace(".", ",")}\u00a0%`;
}

/** Vraie date `YYYY-MM-DD` (le 30 février est refusé). */
export function isRealDay(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** Montant d'une saisie : minutes × taux / 60, arrondi au centime. */
function lineCents(minutes: number, hourlyCents: number): number {
  return Math.round((minutes * hourlyCents) / 60);
}

/** « 1 h 30 », « 45 min », « 2 h ». */
function durationText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
}

/** Texte libre saisi par l'avocat : la mise en forme Markdown n'est jamais interprétée. */

const hasHourly = (a: FeeAgreement) => a.mode === "horaire" || a.mode === "mixte";

function inPeriod(e: TimeEntry, from: string, to: string): boolean {
  return e.work_date >= from && e.work_date <= to;
}

/** Saisies de la période, de la plus ancienne à la plus récente. */
function chronological(entries: TimeEntry[], from: string, to: string): TimeEntry[] {
  return entries
    .filter((e) => inPeriod(e, from, to))
    .sort((a, b) => a.work_date.localeCompare(b.work_date) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}

export interface FeeNoteInput {
  entries: TimeEntry[];
  agreement: FeeAgreement;
  /** `YYYY-MM-DD`, inclus. */
  from: string;
  /** `YYYY-MM-DD`, inclus. */
  to: string;
  header: DocxHeader;
  /** Inclure le forfait sur cette note (défaut : `flatFeeIncluded`). */
  includeFlatFee?: boolean | undefined;
}

/** Message (400) si la note ne peut pas être produite ; null sinon. */
export function checkFeeNote(args: {
  entries: TimeEntry[];
  agreement: FeeAgreement | null;
  from: string;
  to: string;
  includeFlatFee?: boolean | undefined;
}): string | null {
  const { agreement } = args;
  if (!agreement) return FEE_NOTE_MESSAGES.noAgreement;
  if (agreement.mode === "resultat") return FEE_NOTE_MESSAGES.successOnly;
  if (hasHourly(agreement) && agreement.hourly_rate_cents === null) return FEE_NOTE_MESSAGES.noRate;
  const withFlat = flatFeeIncluded(agreement.mode, args.includeFlatFee);
  if (agreement.mode === "forfait") {
    if (!withFlat) return FEE_NOTE_MESSAGES.flatExcluded;
    return agreement.flat_fee_cents === null ? FEE_NOTE_MESSAGES.noFlat : null;
  }
  const billable = chronological(args.entries, args.from, args.to).filter((e) => e.billable);
  if (billable.length === 0 && (!withFlat || agreement.flat_fee_cents === null)) return FEE_NOTE_MESSAGES.noBillable;
  return null;
}

function totals(subtotal: number, vatPct: number | null): string[] {
  const lines = [`**Sous-total HT : ${formatEurosFr(subtotal)}**`];
  if (vatPct === null) return [...lines, "TVA : à compléter"];
  // Entiers uniquement : pas de dérive de flottant sur le demi-centime.
  const vat = Math.round((subtotal * Math.round(vatPct * 100)) / 10_000);
  return [...lines, `TVA (${formatPercentFr(vatPct)}) : ${formatEurosFr(vat)}`, `**Total TTC : ${formatEurosFr(subtotal + vat)}**`];
}

export function buildFeeNoteMarkdown(input: FeeNoteInput): string {
  const { agreement, from, to, header } = input;
  const problem = checkFeeNote({ entries: input.entries, agreement, from, to, includeFlatFee: input.includeFlatFee });
  if (problem) throw new Error(problem);

  const period = chronological(input.entries, from, to);
  const intro = [
    "# NOTE D'HONORAIRES",
    "",
    `Affaire ${plainText(header.caseReference)} — ${plainText(header.clientName)}  `,
    `Période : du ${formatDateFr(from)} au ${formatDateFr(to)}`,
    "",
  ];
  const flat = agreement.flat_fee_cents;

  if (agreement.mode === "forfait") {
    const info = period.filter((e) => e.billable);
    const lines = [
      ...intro,
      "| Désignation | Montant HT |",
      "| --- | ---: |",
      `| Honoraires forfaitaires | ${formatEurosFr(flat as number)} |`,
      "",
      ...totals(flat as number, agreement.vat_rate_pct).map((l) => `${l}  `),
    ];
    if (info.length > 0) {
      lines.push(
        "",
        "## Temps passé sur la période (pour information)",
        "",
        "| Date | Description | Durée |",
        "| --- | --- | --- |",
        ...info.map((e) => `| ${formatDateFr(e.work_date)} | ${plainText(e.description) || "—"} | ${durationText(e.minutes)} |`),
      );
    }
    return [...lines, ""].join("\n");
  }

  const rate = agreement.hourly_rate_cents as number;
  const billable = period.filter((e) => e.billable);
  let subtotal = 0;
  const rows = billable.map((e) => {
    const cents = lineCents(e.minutes, rate);
    subtotal += cents;
    return `| ${formatDateFr(e.work_date)} | ${plainText(e.description) || "—"} | ${durationText(e.minutes)} | ${formatEurosFr(cents)} |`;
  });
  if (agreement.mode === "mixte" && flat !== null && flatFeeIncluded(agreement.mode, input.includeFlatFee)) {
    subtotal += flat;
    rows.push(`| — | Honoraires forfaitaires | — | ${formatEurosFr(flat)} |`);
  }
  return [
    ...intro,
    "| Date | Description | Durée | Montant HT |",
    "| --- | --- | --- | ---: |",
    ...rows,
    "",
    ...totals(subtotal, agreement.vat_rate_pct).map((l) => `${l}  `),
    "",
  ].join("\n");
}

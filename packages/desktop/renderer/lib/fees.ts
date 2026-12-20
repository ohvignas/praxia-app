// Temps passé et honoraires : durées, montants en centimes, totaux. Fonctions pures.
import type { FeeAgreement, TimeEntry } from "@/lib/api/caseFees";

const MAX_MINUTES = 1440;
/** Plafond d'un montant, en centimes (1 000 000 €) — identique au serveur. */
export const MAX_CENTS = 100_000_000;

/** « 1:30 » ou « 90 » → minutes (1 à 1440) ; null si invalide, nul ou hors bornes. */
export function parseDuration(input: string): number | null {
  const text = input.trim();
  const hhmm = /^(\d{1,2}):([0-5]\d)$/.exec(text);
  const minutes = hhmm ? Number(hhmm[1]) * 60 + Number(hhmm[2]) : /^\d{1,4}$/.test(text) ? Number(text) : NaN;
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= MAX_MINUTES ? minutes : null;
}

/** 90 → « 1:30 » (format de saisie). */
export function formatMinutesAsHhmm(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

/** 90 → « 1 h 30 », 45 → « 45 min », 120 → « 2 h ». */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
}

export function totalMinutes(entries: ReadonlyArray<Pick<TimeEntry, "minutes">>): number {
  return entries.reduce((sum, e) => sum + e.minutes, 0);
}

export function billableMinutes(entries: ReadonlyArray<Pick<TimeEntry, "minutes" | "billable">>): number {
  return totalMinutes(entries.filter((e) => e.billable));
}

/**
 * Montant estimé HT en centimes : minutes facturables × taux horaire / 60, arrondi au centime.
 * null hors modes horaire et mixte, ou sans taux renseigné.
 */
export function billableAmountCents(
  entries: ReadonlyArray<Pick<TimeEntry, "minutes" | "billable">>,
  agreement: Pick<FeeAgreement, "mode" | "hourly_rate_cents"> | null,
): number | null {
  if (!agreement || (agreement.mode !== "horaire" && agreement.mode !== "mixte")) return null;
  if (agreement.hourly_rate_cents === null) return null;
  return Math.round((billableMinutes(entries) * agreement.hourly_rate_cents) / 60);
}

/** « 1 350,50 » (virgule française, espaces, point toléré) → centimes ; NaN si invalide ou au-delà du plafond. */
export function parseEurosToCents(input: string): number {
  const parts = input.replace(/\s/g, "").replace(",", ".").split(".");
  const [whole = "", fraction = ""] = parts;
  if (parts.length > 2 || !/^\d+$/.test(whole) || !/^\d{0,2}$/.test(fraction)) return NaN;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return cents <= MAX_CENTS ? cents : NaN;
}

/** « 5,5 » → 5.5 ; NaN hors de 0 à 100 ou illisible. */
export function parsePercent(input: string): number {
  const parts = input.replace(/\s/g, "").replace(",", ".").split(".");
  const [whole = "", fraction = ""] = parts;
  if (parts.length > 2 || !/^\d+$/.test(whole) || !/^\d*$/.test(fraction) || (parts.length === 2 && fraction === "")) return NaN;
  const value = Number(`${whole}.${fraction || "0"}`);
  return value <= 100 ? value : NaN;
}

const EUR = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

/** 135000 → « 1 350,00 € » (fr-FR). */
export function formatEuros(cents: number): string {
  return EUR.format(cents / 100);
}

/** 15050 → « 150,50 » : valeur d'un champ de saisie en euros. */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

/** 7.5 → « 7,5 » : valeur d'un champ de saisie en pourcentage. */
export function percentToInput(pct: number): string {
  return String(pct).replace(".", ",");
}

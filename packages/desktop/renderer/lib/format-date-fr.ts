// Dates affichées en français simple (jamais d'ISO à l'écran).

const MONTHS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];
const MONTHS_SHORT = [
  "janv.", "févr.", "mars", "avr.", "mai", "juin",
  "juil.", "août", "sept.", "oct.", "nov.", "déc.",
];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** « à l'instant », « il y a 5 min », « il y a 1 h », « hier », sinon « 12 nov. ». */
export function formatRelativeFr(iso: string, now: Date): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return iso;
  const diff = now.getTime() - then.getTime();
  if (diff < MINUTE) return "à l'instant";
  if (diff < HOUR) return `il y a ${Math.floor(diff / MINUTE)} min`;
  if (diff < 24 * HOUR) return `il y a ${Math.floor(diff / HOUR)} h`;
  if (diff < 48 * HOUR) return "hier";
  return `${then.getDate()} ${MONTHS_SHORT[then.getMonth()]}`;
}

/** « 2027-01-19 » → « 19 janvier 2027 » (le 1er du mois : « 1er »). */
export function formatDateFr(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  if (!m || !month) return isoDate;
  const day = Number(m[3]);
  return `${day === 1 ? "1er" : day} ${month} ${m[1]}`;
}

/** « 2026-11-19 » ou « 2026-11-19T22:10:00.000Z » → « 19 nov. 2026 » (jour lu dans la chaîne, sans décalage horaire). */
export function formatDateShortFr(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  const month = m ? MONTHS_SHORT[Number(m[2]) - 1] : undefined;
  if (!m || !month) return isoDate;
  const day = Number(m[3]);
  return `${day === 1 ? "1er" : day} ${month} ${m[1]}`;
}

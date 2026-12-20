// Jours calendaires LOCAUX. Une échéance est une date `YYYY-MM-DD` sans heure ni fuseau :
// ne jamais passer par `new Date("YYYY-MM-DD")` (interprété en UTC, décalé d'un jour à 23 h 30).

const pad = (n: number): string => String(n).padStart(2, "0");

/** Jour local de `now`, au format `YYYY-MM-DD`. */
export function todayLocal(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Premier jour du mois local de `now`, au format `YYYY-MM-DD`. */
export function monthStartLocal(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
}

function parts(day: string): [number, number, number] {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return [y, m, d];
}

/** Minuit local du jour `YYYY-MM-DD`. */
export function parseLocalDay(day: string): Date {
  const [y, m, d] = parts(day);
  return new Date(y, m - 1, d);
}

/** Ajoute `n` jours calendaires (négatif accepté) à un jour `YYYY-MM-DD`. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = parts(day);
  return todayLocal(new Date(y, m - 1, d + n));
}

/** Nombre de jours calendaires locaux entre aujourd'hui et `dueDate` (négatif si passé). */
export function daysUntil(dueDate: string, now: Date = new Date()): number {
  const [y, m, d] = parts(dueDate);
  // Différence en UTC de deux dates calendaires : insensible aux changements d'heure.
  const due = Date.UTC(y, m - 1, d);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due - today) / 86_400_000);
}

/** « Aujourd'hui », « Demain », « dans n jours » ; null si l'échéance est passée. */
export function relativeDayLabel(dueDate: string, now: Date = new Date()): string | null {
  const n = daysUntil(dueDate, now);
  if (n < 0) return null;
  if (n === 0) return "Aujourd'hui";
  if (n === 1) return "Demain";
  return `dans ${n} jours`;
}

/** « En retard depuis hier », « En retard de n jours » ; null si la date n'est pas encore passée. */
export function overdueLabel(dueDate: string, now: Date = new Date()): string | null {
  const n = -daysUntil(dueDate, now);
  if (n <= 0) return null;
  if (n === 1) return "En retard depuis hier";
  return `En retard de ${n} jours`;
}

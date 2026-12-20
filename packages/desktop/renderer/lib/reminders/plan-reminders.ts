import type { AgendaDeadline } from "@/lib/api/caseDeadlines";
import { DEADLINE_KIND_LABELS } from "@/lib/deadline-kinds";
import { daysUntil, parseLocalDay } from "@/lib/dates/local-day";

export interface PlannedReminder {
  key: string;
  /** Clés à marquer envoyées (une seule, sauf pour la notification groupée des retards). */
  keys: string[];
  title: string;
  body: string;
}

/** Au-delà, les retards partent en une seule notification (pas de rafale au premier lancement). */
const MAX_SEPARATE_LATE = 2;

const PREFIX: Record<number, string> = {
  0: "Aujourd'hui",
  1: "Demain",
  7: "Dans 7 jours",
};

/** « mardi 1er décembre 2026 » : en français seul le 1er du mois prend « er ». */
function longDateFr(day: string): string {
  const date = parseLocalDay(day);
  const fmt = (o: Intl.DateTimeFormatOptions) => date.toLocaleDateString("fr-FR", o);
  const n = date.getDate();
  return `${fmt({ weekday: "long" })} ${n === 1 ? "1er" : n} ${fmt({ month: "long" })} ${date.getFullYear()}`;
}

/**
 * Rappels à émettre maintenant : échéance non faite à exactement J-7, J-1 ou J0 (jours
 * calendaires locaux) et dont la clé `${id}:${seuil}` n'a pas déjà été envoyée.
 * Pas de rattrapage : un seuil manqué (app fermée) n'est jamais émis après coup.
 * Une échéance passée et non faite donne un rappel « En retard », une seule fois (clé `${id}:retard`) ;
 * plus de deux retards à annoncer partent en une seule notification groupée.
 * Les affaires clôturées n'ont plus de rappel. Le contenu ne porte que le libellé et la référence de
 * l'affaire, jamais le nom du client (une notification s'affiche sur l'écran verrouillé).
 */
export function planReminders(
  deadlines: AgendaDeadline[],
  now: Date,
  alreadySent: Set<string>,
): PlannedReminder[] {
  const late: PlannedReminder[] = [];
  const upcoming: PlannedReminder[] = [];
  for (const d of deadlines) {
    if (d.done_at || d.case_closed_at) continue;
    const n = daysUntil(d.due_date, now);
    if (n < 0) {
      const key = `${d.id}:retard`;
      if (alreadySent.has(key)) continue;
      late.push({
        key,
        keys: [key],
        title: `En retard : ${d.label} (${d.case_reference})`,
        body: `Échéance du ${longDateFr(d.due_date)} · ${DEADLINE_KIND_LABELS[d.kind]}`,
      });
      continue;
    }
    const prefix = PREFIX[n];
    if (prefix === undefined) continue;
    const key = `${d.id}:${n}`;
    if (alreadySent.has(key)) continue;
    upcoming.push({
      key,
      keys: [key],
      title: `${prefix} : ${d.label} (${d.case_reference})`,
      body: `${longDateFr(d.due_date)} · ${DEADLINE_KIND_LABELS[d.kind]}`,
    });
  }
  if (late.length <= MAX_SEPARATE_LATE) return [...late, ...upcoming];
  const grouped: PlannedReminder = {
    key: "retard:groupe",
    keys: late.flatMap((r) => r.keys),
    title: `${late.length} échéances en retard`,
    body: "Ouvrez l'agenda de Praxia pour les voir.",
  };
  return [grouped, ...upcoming];
}

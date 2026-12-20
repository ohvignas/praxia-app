import { useEffect, useState } from "react";
import { listAgenda, listOverdue, type AgendaDeadline } from "@/lib/api/caseDeadlines";
import { addDays, parseLocalDay, todayLocal } from "@/lib/dates/local-day";

export interface UseAgendaResult {
  deadlines: AgendaDeadline[];
  loading: boolean;
  error: Error | null;
}

/**
 * Échéances de toutes les affaires, d'aujourd'hui à aujourd'hui + `days` jours (jours locaux),
 * précédées des délais dépassés et non faits, quelle que soit leur ancienneté. Si l'une des deux
 * lectures échoue, tout est en erreur : un agenda qui tairait les retards serait pire qu'aucun.
 */
export function useAgenda(days: number): UseAgendaResult {
  const [state, setState] = useState<UseAgendaResult>({ deadlines: [], loading: true, error: null });

  useEffect(() => {
    let cancelled = false;
    const from = todayLocal();
    setState({ deadlines: [], loading: true, error: null });
    Promise.all([listOverdue(from), listAgenda(from, addDays(from, days))])
      .then(([overdue, upcoming]) => {
        if (cancelled) return;
        const seen = new Set(overdue.data.map((d) => d.id));
        const deadlines = [...overdue.data, ...upcoming.data.filter((d) => !seen.has(d.id))];
        setState({ deadlines, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState({ deadlines: [], loading: false, error: err instanceof Error ? err : new Error(String(err)) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [days]);

  return state;
}

export interface AgendaGroup {
  title: string;
  deadlines: AgendaDeadline[];
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Délai dépassé et non fait (date strictement avant aujourd'hui). */
export function isOverdue(d: Pick<AgendaDeadline, "due_date" | "done_at">, today: string): boolean {
  return d.done_at === null && d.due_date < today;
}

/**
 * Regroupe des échéances triées : « En retard » en tête (dates passées non faites), puis « Cette semaine » (jusqu'au dimanche inclus), « Semaine
 * prochaine » (lundi → dimanche suivants), puis un groupe par mois (« Décembre 2026 »).
 */
export function groupAgenda(deadlines: readonly AgendaDeadline[], today: string): AgendaGroup[] {
  const mondayIndex = (parseLocalDay(today).getDay() + 6) % 7; // lundi = 0
  const weekEnd = addDays(today, 6 - mondayIndex);
  const nextWeekEnd = addDays(weekEnd, 7);
  const monthFmt = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" });

  const groups: AgendaGroup[] = [];
  const late = deadlines.filter((d) => isOverdue(d, today));
  if (late.length > 0) groups.push({ title: "En retard", deadlines: late });
  for (const d of deadlines) {
    if (d.due_date < today) continue;
    const title =
      d.due_date <= weekEnd
        ? "Cette semaine"
        : d.due_date <= nextWeekEnd
          ? "Semaine prochaine"
          : capitalize(monthFmt.format(parseLocalDay(d.due_date)));
    const last = groups[groups.length - 1];
    if (last && last.title === title) last.deadlines.push(d);
    else groups.push({ title, deadlines: [d] });
  }
  return groups;
}

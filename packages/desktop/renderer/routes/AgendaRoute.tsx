import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarDays, Check } from "lucide-react";
import { PageContainer } from "@/components/common/PageContainer";
import { PageHeader } from "@/components/common/PageHeader";
import { Panel } from "@/components/common/Panel";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useAgenda, groupAgenda } from "@/hooks/useAgenda";
import type { AgendaDeadline } from "@/lib/api/caseDeadlines";
import { DEADLINE_KIND_LABELS } from "@/lib/deadline-kinds";
import { overdueLabel, parseLocalDay, relativeDayLabel, todayLocal } from "@/lib/dates/local-day";

const AGENDA_DAYS = 365;

const longDate = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

function AgendaRow({ deadline }: { deadline: AgendaDeadline }) {
  const done = deadline.done_at !== null;
  const relative = relativeDayLabel(deadline.due_date);
  const late = done ? null : overdueLabel(deadline.due_date);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3">
      <span className="w-56 shrink-0 text-[13px] font-medium text-foreground first-letter:uppercase">
        {longDate.format(parseLocalDay(deadline.due_date))}
      </span>
      <span className="w-40 shrink-0">
        {done ? (
          <StatusBadge tone="success" icon={Check}>Fait</StatusBadge>
        ) : late ? (
          <StatusBadge tone="error" icon={AlertTriangle}>{late}</StatusBadge>
        ) : relative ? (
          <StatusBadge tone={relative === "Aujourd'hui" || relative === "Demain" ? "warning" : "muted"}>
            {relative}
          </StatusBadge>
        ) : null}
      </span>
      <StatusBadge tone="muted">{DEADLINE_KIND_LABELS[deadline.kind]}</StatusBadge>
      <span className={`min-w-0 flex-1 truncate text-[13px] ${done ? "text-muted-foreground" : "text-foreground"}`}>
        {deadline.label}
      </span>
      {deadline.case_closed_at ? <span className="text-[12px] text-muted-foreground">affaire clôturée</span> : null}
      <Link
        to={`/cases/${deadline.case_id}`}
        aria-label={`Ouvrir l'affaire ${deadline.case_reference}`}
        className="inline-flex min-h-6 items-center rounded-sm font-mono text-[12px] text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {deadline.case_reference}
      </Link>
    </li>
  );
}

export function AgendaRoute() {
  const { deadlines, loading, error } = useAgenda(AGENDA_DAYS);
  const [showDone, setShowDone] = useState(false);

  const groups = useMemo(
    () => groupAgenda(showDone ? deadlines : deadlines.filter((d) => d.done_at === null), todayLocal()),
    [deadlines, showDone],
  );

  return (
    <PageContainer>
      <PageHeader title="Agenda" description="Les échéances de toutes vos affaires : les délais dépassés non faits, puis l'année à venir." />

      <label className="inline-flex min-h-6 items-center gap-2 text-[13px] text-foreground">
        <input
          type="checkbox"
          checked={showDone}
          onChange={(e) => setShowDone(e.target.checked)}
          className="size-4 rounded-sm border-border accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        Afficher les échéances faites
      </label>

      {loading ? (
        <p role="status" className="text-[13px] text-muted-foreground">Chargement de l'agenda…</p>
      ) : error ? (
        <p role="alert" className="rounded-md border border-error/40 bg-error/10 px-3 py-2 text-[13px] text-foreground">
          Impossible de charger l'agenda. Réessayez dans un instant.
        </p>
      ) : groups.length === 0 ? (
        <Panel className="border-dashed">
          <div className="flex flex-col items-center gap-3 px-5 py-12 text-center">
            <CalendarDays size={24} strokeWidth={1.5} className="text-muted-foreground" />
            <p className="text-[13px] text-muted-foreground">
              Aucune échéance à venir. Ajoutez-en depuis la vue d'ensemble d'une affaire.
            </p>
          </div>
        </Panel>
      ) : (
        groups.map((group) => (
          <section key={group.title} className="space-y-2">
            <h2 className="text-[15px] font-semibold text-foreground">{group.title}</h2>
            <Panel>
              <ul className="divide-y divide-border">
                {group.deadlines.map((d) => (
                  <AgendaRow key={d.id} deadline={d} />
                ))}
              </ul>
            </Panel>
          </section>
        ))
      )}
    </PageContainer>
  );
}

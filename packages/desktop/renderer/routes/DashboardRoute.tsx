import {
  FileText,
  ShieldCheck,
  Upload,
  CalendarClock,
  Plus,
  BookOpen,
  HardDrive,
  Globe,
  AlertTriangle,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { StatCard } from "@/components/common/StatCard";
import { StatCardSkeleton } from "@/components/common/StatCardSkeleton";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { EmptyState } from "@/components/common/EmptyState";
import { QuickAction } from "./dashboard/QuickAction";
import { NewCaseDialog } from "@/components/cases/NewCaseDialog";
import { CasePickerDialog } from "@/components/cases/CasePickerDialog";
import { PageContainer } from "@/components/common/PageContainer";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { useDashboardData } from "@/hooks/useDashboardData";
import { useProfile } from "@/hooks/useProfile";
import { isOverdue, useAgenda } from "@/hooks/useAgenda";
import { DEADLINE_KIND_LABELS } from "@/lib/deadline-kinds";
import { overdueLabel, parseLocalDay, relativeDayLabel, todayLocal } from "@/lib/dates/local-day";
import { complianceAccent } from "@/lib/compliance";
import { useCapabilities } from "@/lib/agent/capabilities-store";
import { useAiModelSettings } from "@/hooks/useAiModelSettings";
import { dashboardPrivacyBadges, dashboardPrivacyLine } from "@/lib/ai-model-copy";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

// Titres de civilité qu'on saute pour trouver le prénom (« Me Hélène Martin » → « Hélène »).
const CIVILITY = /^(me|maître|maitre|mme|m\.?|mlle|dr)$/i;

function firstNameOf(displayName: string | undefined): string | null {
  const tokens = (displayName ?? "").trim().split(/\s+/).filter(Boolean);
  return tokens.find((t) => !CIVILITY.test(t)) ?? null;
}

const UPCOMING_DAYS = 7;
const UPCOMING_MAX = 5;
const shortDate = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" });

export function DashboardRoute() {
  const { data, loading, hadFailures, reload: reloadDashboard } = useDashboardData();
  const agenda = useAgenda(UPCOMING_DAYS);
  // Un délai dépassé et non fait ne disparaît jamais : tous les retards, puis 5 échéances à venir au plus.
  const todayIso = todayLocal();
  const late = agenda.deadlines.filter((d) => isOverdue(d, todayIso));
  const upcoming = [
    ...late,
    ...agenda.deadlines.filter((d) => d.done_at === null && d.due_date >= todayIso).slice(0, UPCOMING_MAX),
  ];
  const profile = useProfile();
  const [newCaseOpen, setNewCaseOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const navigate = useNavigate();
  // Promesse de souveraineté exacte : avec la recherche sur internet, les questions de recherche sortent du Mac.
  const webSearch = useCapabilities((s) => s.webSearch);
  const { status: aiStatus, premiumActive, providerName } = useAiModelSettings();
  const privacyLine = dashboardPrivacyLine(aiStatus, webSearch, premiumActive === true, providerName);
  const privacyBadges = dashboardPrivacyBadges(aiStatus, premiumActive === true, providerName);

  const today = new Date().toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const firstName = firstNameOf(profile.data?.display_name);
  const profileIncomplete = !profile.loading && profile.data !== null && !profile.data.display_name?.trim();

  return (
    <PageContainer>
      {profileIncomplete && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-warning/30 bg-warning/5 px-4 py-3">
          <p className="text-[13px] text-foreground">Votre profil n'est pas complété.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => navigate("/settings/profile")}>
            Continuer la configuration
          </Button>
        </div>
      )}

      <div className="space-y-2">
        <h1 className="text-[24px] font-semibold tracking-tight text-foreground">
          {firstName ? `Bonjour ${firstName}` : "Bonjour"}
        </h1>
        <p className="text-[14px] text-foreground">
          Praxia lit les pièces de vos affaires et répond à vos questions en citant ses sources.
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {privacyBadges.map((b) => {
            const badge = (
              <StatusBadge
                key={b.kind}
                tone={b.tone}
                icon={b.kind === "storage" ? (b.tone === "success" ? ShieldCheck : HardDrive) : Globe}
              >
                {b.label}
              </StatusBadge>
            );
            if (!b.hint) return badge;
            // Infobulle atteignable au clavier : le badge reçoit le focus.
            return (
              <TooltipProvider key={b.kind} delayDuration={150}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span tabIndex={0} className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {badge}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">{b.hint}</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            );
          })}
          {privacyLine ? <p className="text-[12.5px] text-muted-foreground">{privacyLine}</p> : null}
        </div>
        <p className="text-[12.5px] text-muted-foreground first-letter:uppercase">{today}</p>
      </div>

      {/* Dev-only notice when backend is unreachable */}
      {import.meta.env.DEV && hadFailures && (
        <p className="rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-500/10 px-3 py-1.5 text-[11.5px] text-amber-700 dark:text-amber-400">
          Backend non joignable : KPIs indisponibles (affichés « - »). (dev only)
        </p>
      )}

      {/* KPIs — real data only (Dossiers actifs + Conformité). */}
      <div className="grid grid-cols-2 gap-3" aria-busy={loading ? "true" : "false"}>
        {loading ? (
          <StatCardSkeleton />
        ) : (
          <StatCard
            icon={FileText}
            label="Affaires actives"
            value={data.activeCasesCount !== null ? String(data.activeCasesCount) : "-"}
          />
        )}
        {loading ? (
          <StatCardSkeleton />
        ) : (
          <StatCard
            icon={ShieldCheck}
            label="Conformité"
            value={
              data.score === null ? "-" : data.scoreEvaluated ? String(data.score) : "Non évalué"
            }
            {...(data.score !== null && !data.scoreEvaluated ? { detail: "Rien n'a encore été contrôlé" } : {})}
            {...(data.scoreExplanation ? { detail: data.scoreExplanation } : {})}
            {...(data.score !== null && data.scoreEvaluated ? { accent: complianceAccent(data.score) } : {})}
          />
        )}
      </div>

      {/* Bento 2 cols — no backend feed yet, honest empty-states. */}
      <div className="grid grid-cols-2 gap-3">
        <Panel>
          <PanelHeader
            title="Dans les 7 prochains jours"
            action={
              <Link
                to="/agenda"
                className="inline-flex min-h-6 items-center rounded-sm text-[12.5px] text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Voir l'agenda
              </Link>
            }
          />
          <div className="px-5 pb-5">
            {agenda.loading ? (
              <p role="status" className="pt-4 text-[12.5px] text-muted-foreground">Chargement…</p>
            ) : agenda.error ? (
              <p role="alert" className="pt-4 text-[12.5px] text-foreground">
                Impossible de charger les échéances.
              </p>
            ) : upcoming.length === 0 ? (
              <EmptyState
                icon={CalendarClock}
                title="Aucune échéance à venir"
                description="Aucune échéance dans les 7 prochains jours."
              />
            ) : (
              <ul className="divide-y divide-border">
                {upcoming.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2.5">
                    {overdueLabel(d.due_date) ? (
                      <span className="inline-flex shrink-0 items-baseline gap-1 text-[12.5px] font-semibold text-foreground">
                        <AlertTriangle size={12} strokeWidth={1.5} aria-hidden="true" className="shrink-0 self-center text-error" />
                        {overdueLabel(d.due_date)}
                      </span>
                    ) : (
                      <span className="shrink-0 text-[12.5px] font-medium text-foreground">
                        {relativeDayLabel(d.due_date) ?? shortDate.format(parseLocalDay(d.due_date))}
                      </span>
                    )}
                    <span className="order-last min-w-0 basis-full text-[13px] text-foreground">
                      <span className="text-muted-foreground">{DEADLINE_KIND_LABELS[d.kind]} · </span>
                      {d.label}
                    </span>
                    {d.case_closed_at ? <span className="shrink-0 text-[12px] text-muted-foreground">affaire clôturée</span> : null}
                    <Link
                      to={`/cases/${d.case_id}`}
                      aria-label={`Ouvrir l'affaire ${d.case_reference}`}
                      className="ml-auto inline-flex min-h-6 items-center rounded-sm font-mono text-[12px] text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {d.case_reference}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>

        <Panel>
          <PanelHeader title="Affaires récentes" />
          <div className="px-5 pb-5">
            {loading ? (
              <p className="text-[13px] text-muted-foreground">Chargement…</p>
            ) : data.activeCasesCount === null ? (
              <div role="alert" className="flex items-center gap-3">
                <p className="text-[13px] text-muted-foreground">Les affaires n'ont pas pu être chargées.</p>
                <Button type="button" variant="outline" size="sm" onClick={reloadDashboard}>
                  Réessayer
                </Button>
              </div>
            ) : data.recentCases.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">Aucune affaire en cours.</p>
            ) : (
              <ul className="divide-y divide-border">
                {data.recentCases.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 py-2">
                    <Link
                      to={`/cases/${c.id}`}
                      className="min-h-6 min-w-0 flex-1 break-words rounded-sm py-0.5 text-[13px] font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {c.client}
                      <span className="font-normal text-muted-foreground"> · {c.matter}</span>
                    </Link>
                    <span className="shrink-0 text-[12px] text-muted-foreground">Créée {c.updated}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>
      </div>

      {/* Quick actions — every button navigates somewhere real. */}
      <div className="grid grid-cols-3 gap-3">
        <QuickAction
          icon={Plus}
          title="Nouvelle affaire"
          description="Démarrer une nouvelle affaire client."
          onClick={() => setNewCaseOpen(true)}
        />
        <QuickAction
          icon={Upload}
          title="Ajouter des pièces"
          description="Choisir une affaire, puis importer ses fichiers."
          onClick={() => setPickerOpen(true)}
          tourId="importer-pieces"
        />
        <QuickAction
          icon={BookOpen}
          title="Bibliothèque"
          description="Codes, lois et jurisprudence français."
          onClick={() => navigate("/library")}
        />
      </div>

      <NewCaseDialog open={newCaseOpen} onClose={() => setNewCaseOpen(false)} />
      <CasePickerDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(caseId) => {
          setPickerOpen(false);
          navigate(`/cases/${caseId}/pieces?import=1`);
        }}
      />
    </PageContainer>
  );
}

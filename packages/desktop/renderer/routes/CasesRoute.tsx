import { useEffect, useMemo, useState } from "react";
import { useMatch, useNavigate } from "react-router-dom";
import { AlertTriangle, FileText, FileStack, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { AffairesKanban } from "@/components/affaires/AffairesKanban";
import { AffairesViewToggle, type AffairesViewMode } from "@/components/affaires/AffairesViewToggle";
import { CasesTable } from "@/components/cases/CasesTable";
import { CasesTableSkeleton } from "@/components/cases/CasesTableSkeleton";
import { EmptyState } from "@/components/common/EmptyState";
import { NewCaseDialog } from "@/components/cases/NewCaseDialog";
import { PageContainer } from "@/components/common/PageContainer";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { useCases } from "@/hooks/useCases";
import { applyFilters, totalPieces } from "@/lib/cases/filter";
import { readAffairesView, writeAffairesView } from "@/lib/cases/affaires-view";
import { normalizeCaseWorkflowStatus } from "@/lib/cases/workflow-status";
import type { CaseFixture } from "@/lib/fixtures/cases";

type CasesFilter = "all" | "open" | "closed";

export function CasesRoute() {
  const cases = useCases();
  const navigate = useNavigate();
  // /cases/new (CTA « Nouveau dossier » de la sidebar) ouvre directement le dialog.
  const isNewRoute = useMatch("/cases/new") != null;
  const [query, setQuery] = useState("");
  const [view, setView] = useState<AffairesViewMode>(() => readAffairesView());
  const [filter, setFilter] = useState<CasesFilter>("all");
  const [dialogOpen, setDialogOpen] = useState(isNewRoute);
  // Le composant reste monté entre /cases et /cases/new (même élément) → un useState
  // initial ne suffit pas : on synchronise l'ouverture sur le passage à /cases/new.
  useEffect(() => {
    if (isNewRoute) setDialogOpen(true);
  }, [isNewRoute]);

  const pieces = useMemo(() => totalPieces(cases.data), [cases.data]);
  const visible = useMemo(() => {
    const found = applyFilters(cases.data, query);
    if (filter === "all") return found;
    const closed = (c: CaseFixture) => normalizeCaseWorkflowStatus(c.workflow_status) === "closed";
    return found.filter((c) => (filter === "closed" ? closed(c) : !closed(c)));
  }, [cases.data, query, filter]);

  return (
    <PageContainer>
      <PageHeader
        title="Affaires"
        description="L'ensemble des affaires clients du cabinet."
        action={
          <Button type="button" onClick={() => setDialogOpen(true)}>
            <Plus size={13} strokeWidth={1.5} />
            Nouvelle affaire
          </Button>
        }
      />

      {!cases.error && (
        <div className="grid grid-cols-2 gap-3">
          <StatCard icon={FileText} label="Affaires" value={String(cases.data.length)} />
          <StatCard icon={FileStack} label="Pièces prêtes" value={String(pieces)} />
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <div className="relative w-72">
          <Search size={14} strokeWidth={1.5} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            aria-label="Rechercher une affaire ou un client"
            placeholder="Rechercher une affaire, un client…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full h-9 pl-8 pr-3 rounded-md border border-border bg-card text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
        </div>
        <Tabs value={filter} onValueChange={(v) => setFilter(v as CasesFilter)}>
          <TabsList>
            <TabsTrigger value="all">Toutes</TabsTrigger>
            <TabsTrigger value="open">En cours</TabsTrigger>
            <TabsTrigger value="closed">Clôturées</TabsTrigger>
          </TabsList>
        </Tabs>
        <AffairesViewToggle
          view={view}
          onChange={(next) => {
            writeAffairesView(next);
            setView(next);
          }}
        />
      </div>

      <ErrorBoundary>
        <div aria-busy={cases.loading ? "true" : "false"}>
          {cases.loading ? (
            <CasesTableSkeleton />
          ) : cases.error ? (
            <div role="alert">
              <EmptyState
                icon={AlertTriangle}
                title="Affaires indisponibles"
                description="Impossible de charger les affaires. Vérifiez que Praxia est bien lancé, puis réessayez."
                action={
                  <Button type="button" variant="outline" onClick={cases.reload}>
                    Réessayer
                  </Button>
                }
              />
            </div>
          ) : visible.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="Aucune affaire"
              description={emptyMessage(query, filter)}
            />
          ) : view === "kanban" ? (
            <AffairesKanban
              showClient
              onStatusChanged={cases.reload}
              affaires={toKanbanItems(visible)}
            />
          ) : (
            <CasesTable cases={visible} />
          )}
        </div>
      </ErrorBoundary>

      <NewCaseDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          // Revenir à /cases pour que /cases/new ne « ré-ouvre » pas le dialog au render.
          if (isNewRoute) navigate("/cases", { replace: true });
        }}
        onCreated={cases.reload}
      />
    </PageContainer>
  );
}

/** Message de liste vide : la formule « recherche » seulement quand une recherche est active. */
function emptyMessage(query: string, filter: CasesFilter): string {
  if (query.trim() !== "") return "Aucune affaire ne correspond à vos critères de recherche.";
  if (filter === "closed") return "Aucune affaire clôturée.";
  if (filter === "open") return "Aucune affaire en cours.";
  return "Aucune affaire pour le moment.";
}

function toKanbanItems(cases: readonly CaseFixture[]) {
  return cases.map((c) => ({
    id: c.id,
    reference: c.ref,
    matter: c.matter,
    workflow_status: normalizeCaseWorkflowStatus(c.workflow_status),
    created_at: c.created_at ?? "",
    client_name: c.client,
  }));
}

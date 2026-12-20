import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { FileText, FileSignature, AlertCircle, ListChecks, CalendarClock } from "lucide-react";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { StatCard } from "@/components/common/StatCard";
import { EmptyState } from "@/components/common/EmptyState";
import { Skeleton } from "@/components/common/Skeleton";
import { refreshCaseDetail, useCaseDetail } from "@/hooks/useCaseDetail";
import { useCaseDocuments } from "@/hooks/useCaseDocuments";
import { useCaseTasks } from "@/hooks/useCaseTasks";
import { useCaseDeadlines } from "@/hooks/useCaseDeadlines";
import { analysisContext, useCaseAnalysis } from "@/hooks/useCaseAnalysis";
import { PageContainer } from "@/components/common/PageContainer";
import { CLIENT_ROLE_LABELS } from "@/components/cases/ClientRoleField";
import { EditCaseDialog } from "@/components/cases/EditCaseDialog";
import { ClientIdentityBadge } from "@/components/clients/ClientIdentityBadge";
import { ConflictTrace } from "@/components/cases/ConflictTrace";
import { ClosedCaseBanner } from "@/components/cases/ClosedCaseBanner";
import { readConclusionsDraft } from "@/hooks/useConclusionsDraft";
import { loadCaseGenerations } from "@/lib/generation-memory";
import { AnalysisCard } from "./overview/AnalysisCard";
import { StrengthsCard } from "./overview/StrengthsCard";
import { TasksCard } from "./overview/TasksCard";
import { CalendarCard } from "./overview/CalendarCard";
import { messageUtilisateur } from "@/lib/api/user-message";

function TabPanel({ children }: { children: React.ReactNode }) {
  return (
    <PageContainer role="tabpanel" aria-labelledby="case-tab-overview">
      {children}
    </PageContainer>
  );
}

export function OverviewTab() {
  const { id } = useParams<{ id: string }>();
  const [editing, setEditing] = useState(false);
  const caseDetail = useCaseDetail(id);
  const documents = useCaseDocuments(id);
  const tasks = useCaseTasks(id);
  const deadlines = useCaseDeadlines(id);
  // Relit le compteur « Conclusions » une fois les générations chargées de la base chiffrée.
  const [, setGenerationsLoaded] = useState(0);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void loadCaseGenerations(id).then(() => {
      if (!cancelled) setGenerationsLoaded((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);
  const detail = caseDetail.data;
  const context = analysisContext(
    detail?.client_role
      ? {
          clientName: detail.client_name,
          clientRole: detail.client_role,
          opposingParty: detail.opposing_party ?? null,
          court: detail.court ?? null,
        }
      : null,
  );
  const synthesisAnalysis = useCaseAnalysis(id, "synthesis", context);
  const strengthsAnalysis = useCaseAnalysis(id, "strengths", context);
  const financialAnalysis = useCaseAnalysis(id, "financial", context);

  if (caseDetail.loading) {
    return (
      <TabPanel>
        <div className="grid grid-cols-4 gap-3">
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-[76px] rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-48 rounded-xl" />
      </TabPanel>
    );
  }

  if (caseDetail.error || !caseDetail.data) {
    return (
      <TabPanel>
        <EmptyState
          icon={AlertCircle}
          title="Vue d'ensemble indisponible"
          description={
            messageUtilisateur(caseDetail.error, "Impossible de charger les informations de l'affaire.")
          }
        />
      </TabPanel>
    );
  }

  const case_ = caseDetail.data;
  const pieceCount = documents.loading ? "…" : String(documents.data.length);
  const openTasks = tasks.loading
    ? "…"
    : String(tasks.tasks.filter((t) => !t.done).length);
  const deadlineCount = deadlines.loading ? "…" : String(deadlines.deadlines.length);

  const conclusionsValue = id && readConclusionsDraft(id) ? "1 brouillon" : "Aucun";
  const missing = !case_.client_role || !case_.opposing_party || !case_.court;

  const partiesCard = (
    <Panel>
      <PanelHeader
        title="Parties & juridiction"
        action={
          missing ? (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="text-[12.5px] text-foreground underline underline-offset-2 hover:text-muted-foreground"
            >
              Renseigner
            </button>
          ) : undefined
        }
      />
      <dl className="px-5 py-4 grid grid-cols-1 gap-y-3 text-[12.5px]">
        <div>
          <dt className="text-muted-foreground">Client</dt>
          <dd className="flex flex-wrap items-center gap-2 text-foreground font-medium">
            {case_.client_name}
            <ClientIdentityBadge clientId={case_.client_id} />
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Partie représentée</dt>
          <dd className="text-foreground font-medium">
            {case_.client_role ? CLIENT_ROLE_LABELS[case_.client_role] : "Non renseignée"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Partie adverse</dt>
          <dd className="text-foreground font-medium">{case_.opposing_party ?? "Non renseignée"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Avocat adverse</dt>
          <dd className="text-foreground font-medium">{case_.opposing_counsel ?? "Non renseigné"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Juridiction saisie</dt>
          <dd className="text-foreground font-medium">{case_.court ?? "Non renseignée"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Référence</dt>
          <dd className="text-foreground font-mono text-[11.5px]">{case_.reference}</dd>
        </div>
        <ConflictTrace case_={case_} />
      </dl>
      <EditCaseDialog
        open={editing}
        initial={{
          id: case_.id,
          ref: case_.reference,
          client: case_.client_name,
          ...(case_.client_id ? { client_id: case_.client_id } : {}),
          matter: case_.matter,
          ...(case_.jurisdiction_id ? { jurisdiction: case_.jurisdiction_id } : {}),
          ...(case_.client_role ? { client_role: case_.client_role } : {}),
          ...(case_.opposing_party ? { opposing_party: case_.opposing_party } : {}),
          ...(case_.court ? { court: case_.court } : {}),
          ...(case_.opposing_counsel ? { opposing_counsel: case_.opposing_counsel } : {}),
        }}
        onClose={() => setEditing(false)}
        onSaved={() => refreshCaseDetail(case_.id)}
      />
    </Panel>
  );

  return (
    <TabPanel>
      {case_.workflow_status === "closed" && case_.closed_at && (
        <ClosedCaseBanner
          closedAt={case_.closed_at}
          reason={case_.closure_reason ?? null}
          retainUntil={case_.retain_until ?? null}
        />
      )}
      {/* Real stats — full-width 4-up */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={FileText} label="Pièces" value={pieceCount} />
        <StatCard icon={FileSignature} label="Conclusions" value={conclusionsValue} />
        <StatCard icon={ListChecks} label="Tâches ouvertes" value={openTasks} />
        <StatCard icon={CalendarClock} label="Échéances" value={deadlineCount} />
      </div>

      {documents.error && (
        <EmptyState
          icon={AlertCircle}
          title="Pièces indisponibles"
          description={messageUtilisateur(documents.error, "Impossible de charger les pièces de l'affaire.")}
        />
      )}

      {/* Full-width bento — 3 balanced columns on wide screens */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
        <div className="space-y-4">
          <AnalysisCard
            title="Synthèse de l'affaire"
            cta="Générer la synthèse juridique de l'affaire à partir des pièces"
            subject="la synthèse"
            analysis={synthesisAnalysis}
            caseId={id}
          />
          <CalendarCard deadlines={deadlines} caseId={id} />
        </div>

        <div className="space-y-4">
          <StrengthsCard analysis={strengthsAnalysis} caseId={id} />
          <TasksCard tasks={tasks} />
        </div>

        <div className="space-y-4">
          {partiesCard}
          <AnalysisCard
            title="Enjeu financier"
            cta="Identifier les enjeux financiers de l'affaire à partir des pièces"
            subject="l'enjeu financier"
            analysis={financialAnalysis}
            caseId={id}
          />
        </div>
      </div>
    </TabPanel>
  );
}

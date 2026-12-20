import { Navigate, Outlet, useMatch, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import { CaseDetailHeader } from "@/components/cases/CaseDetailHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { Skeleton } from "@/components/common/Skeleton";
import { PageContainer } from "@/components/common/PageContainer";
import { useCaseDetail } from "@/hooks/useCaseDetail";
import { mapCaseDtoToFixture } from "@/lib/api/cases";
import { CaseAssistantSurface } from "./case-detail/CaseAssistantSurface";
import { messageUtilisateur } from "@/lib/api/user-message";

export function CaseDetailRoute() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error, notFound } = useCaseDetail(id);

  // Onglet Assistant actif ? (URL-driven, comme les NavLinks de l'entête.)
  const onAssistant = useMatch("/cases/:id/assistant") != null;
  // Montage paresseux : on ne crée le runtime agent qu'au 1er passage sur
  // l'onglet, puis on le GARDE monté (masqué en CSS) pour survivre aux switchs.
  const [assistantMounted, setAssistantMounted] = useState(false);
  useEffect(() => {
    if (onAssistant) setAssistantMounted(true);
  }, [onAssistant]);

  if (!id || notFound) {
    return <Navigate to="/cases" replace />;
  }

  if (loading) {
    return (
      <div className="px-6 pt-5 pb-4 border-b border-border" aria-busy="true" aria-label="Chargement de l'affaire">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="mt-3 h-7 w-72" />
        <Skeleton className="mt-3 h-4 w-52" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <PageContainer>
        <EmptyState
          icon={AlertCircle}
          title="Affaire indisponible"
          description={messageUtilisateur(error, "Impossible de charger cette affaire pour le moment.")}
        />
      </PageContainer>
    );
  }

  return (
    <div className="flex h-full flex-col min-h-0">
      <CaseDetailHeader case_={mapCaseDtoToFixture(data)} />
      <div className="flex-1 min-h-0 overflow-hidden">
        {/* Onglets non-assistant : masqués (pas démontés) quand l'assistant est visible. */}
        <div className={onAssistant ? "hidden" : "h-full overflow-auto"}>
          <Outlet />
        </div>
        {/* Surface assistant persistante : montée 1× au 1er passage, gardée vivante. */}
        {assistantMounted && (
          <div className={onAssistant ? "h-full" : "hidden"}>
            <CaseAssistantSurface />
          </div>
        )}
      </div>
    </div>
  );
}

import { Navigate, Outlet, useParams } from "react-router-dom";
import { AlertCircle } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { PageContainer } from "@/components/common/PageContainer";
import { Skeleton } from "@/components/common/Skeleton";
import { useClientDetail } from "@/hooks/useClientDetail";
import { ClientDetailHeader } from "@/components/clients/ClientDetailHeader";
import type { ClientDetailResponse } from "@/lib/api/clients";
import { messageUtilisateur } from "@/lib/api/user-message";

export interface ClientDetailOutletContext {
  detail: ClientDetailResponse;
  reload: () => void;
}

export function ClientDetailRoute() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error, notFound, reload } = useClientDetail(id);

  if (!id || notFound) {
    return <Navigate to="/clients" replace />;
  }

  if (loading && !data) {
    return (
      <PageContainer aria-busy="true" data-testid="client-detail-skeleton">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-4 h-8 w-64" />
        <Skeleton className="mt-6 h-48 w-full" />
      </PageContainer>
    );
  }

  if (error || !data) {
    return (
      <PageContainer>
        <EmptyState
          icon={AlertCircle}
          title="Client indisponible"
          description={messageUtilisateur(error, "Impossible de charger ce client.")}
        />
      </PageContainer>
    );
  }

  return (
    <div className="flex h-full flex-col min-h-0">
      <ClientDetailHeader detail={data} onReload={reload} />
      <div className="flex-1 min-h-0 overflow-auto">
        <Outlet context={{ detail: data, reload } satisfies ClientDetailOutletContext} />
      </div>
    </div>
  );
}

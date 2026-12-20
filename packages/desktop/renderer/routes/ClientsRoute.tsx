import { useEffect, useMemo, useState } from "react";
import { useMatch, useNavigate } from "react-router-dom";
import { Building2, FileText, Mail, Plus, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { EmptyState } from "@/components/common/EmptyState";
import { PageContainer } from "@/components/common/PageContainer";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { useClients } from "@/hooks/useClients";
import { useCases } from "@/hooks/useCases";
import { ClientsTable, type ClientRow } from "@/components/clients/ClientsTable";
import { ClientsTableSkeleton } from "@/components/clients/ClientsTableSkeleton";
import { NewClientDialog } from "@/components/clients/NewClientDialog";
import { messageUtilisateur } from "@/lib/api/user-message";

function filterClients(clients: readonly ClientRow[], query: string): ClientRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...clients];
  return clients.filter(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      (c.contact?.toLowerCase().includes(q) ?? false) ||
      c.emails.some((e) => e.toLowerCase().includes(q)),
  );
}

export function ClientsRoute() {
  const clients = useClients();
  const cases = useCases();
  const navigate = useNavigate();
  const isNewRoute = useMatch("/clients/new") != null;
  const [query, setQuery] = useState("");
  const [dialogOpen, setDialogOpen] = useState(isNewRoute);

  useEffect(() => {
    if (isNewRoute) setDialogOpen(true);
  }, [isNewRoute]);

  const rows = useMemo((): ClientRow[] => {
    const counts = new Map<string, number>();
    for (const c of cases.data) {
      if (c.client_id) counts.set(c.client_id, (counts.get(c.client_id) ?? 0) + 1);
    }
    return clients.data.map((c) => ({
      ...c,
      affairesCount: counts.get(c.id) ?? 0,
    }));
  }, [clients.data, cases.data]);

  const visible = useMemo(() => filterClients(rows, query), [rows, query]);
  const withEmails = rows.filter((c) => c.emails.length > 0).length;
  const totalAffaires = cases.data.length;

  return (
    <PageContainer>
      <PageHeader
        title="Clients"
        description="Vos clients et leurs affaires — source de vérité du cabinet."
        action={
          <Button type="button" onClick={() => setDialogOpen(true)}>
            <Plus size={13} strokeWidth={1.5} />
            Nouveau client
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Users} label="Clients" value={String(rows.length)} />
        <StatCard icon={FileText} label="Affaires" value={String(totalAffaires)} />
        <StatCard icon={Mail} label="Avec email" value={String(withEmails)} />
        <StatCard icon={Building2} label="Sans affaire" value={String(rows.filter((c) => c.affairesCount === 0).length)} />
      </div>

      <div className="flex items-center justify-end">
        <div className="relative w-72">
          <Search
            size={14}
            strokeWidth={1.5}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            aria-label="Rechercher un client"
            placeholder="Rechercher un client…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full h-9 pl-8 pr-3 rounded-md border border-border bg-card text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
        </div>
      </div>

      <ErrorBoundary>
        <div aria-busy={clients.loading ? "true" : "false"}>
          {clients.loading ? (
            <ClientsTableSkeleton />
          ) : clients.error ? (
            <EmptyState
              icon={Users}
              title="Clients indisponibles"
              description={`La liste des clients n'a pas pu être chargée. ${messageUtilisateur(clients.error)}`}
              action={
                <Button type="button" size="sm" onClick={clients.reload}>
                  Réessayer
                </Button>
              }
            />
          ) : visible.length === 0 ? (
            <EmptyState
              icon={Users}
              title={rows.length === 0 ? "Aucun client" : "Aucun résultat"}
              description={
                rows.length === 0
                  ? "Créez votre premier client pour y rattacher des affaires et des emails."
                  : "Aucun client ne correspond à votre recherche."
              }
              action={
                rows.length === 0 ? (
                  <Button type="button" size="sm" onClick={() => setDialogOpen(true)}>
                    <Plus size={13} strokeWidth={1.5} />
                    Nouveau client
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ClientsTable clients={visible} />
          )}
        </div>
      </ErrorBoundary>

      <NewClientDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          if (isNewRoute) navigate("/clients", { replace: true });
        }}
        onCreated={(client) => navigate(`/clients/${client.id}`)}
      />
    </PageContainer>
  );
}

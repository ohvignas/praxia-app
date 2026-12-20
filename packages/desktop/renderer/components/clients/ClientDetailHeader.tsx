import { useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { ChevronRight, FileText, Mail, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/common/Avatar";
import { StatCard } from "@/components/common/StatCard";
import { NewCaseDialog } from "@/components/cases/NewCaseDialog";
import { EditClientDialog } from "@/components/clients/EditClientDialog";
import type { ClientDetailResponse } from "@/lib/api/clients";
import { clientAvatarTone, clientInitials, clientKindLabel } from "@/lib/clients/display";

const TABS = [
  { id: "overview", label: "Vue d'ensemble", segment: "" },
  { id: "affaires", label: "Affaires", segment: "affaires" },
  { id: "messages", label: "Messages", segment: "messages" },
] as const;

export function ClientDetailHeader({
  detail,
  onReload,
}: {
  detail: ClientDetailResponse;
  onReload: () => void;
}) {
  const { client, affaires } = detail;
  const [editOpen, setEditOpen] = useState(false);
  const [newAffaireOpen, setNewAffaireOpen] = useState(false);
  const since = new Date(client.created_at).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <div className="shrink-0 border-b border-border bg-background">
      <div className="mx-auto w-full max-w-[1200px] px-6 pt-5 pb-0">
        <nav aria-label="Fil d'Ariane" className="mb-3 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <Link to="/clients" className="hover:text-foreground">Clients</Link>
          <ChevronRight size={11} strokeWidth={1.5} />
          <span className="text-foreground">{client.name}</span>
        </nav>
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <Avatar initials={clientInitials(client.name)} tone={clientAvatarTone(client.name)} />
            <div className="min-w-0 space-y-1">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">{client.name}</h1>
              <p className="text-[12.5px] text-muted-foreground">{clientKindLabel(client.kind)}</p>
              {client.contact ? (
                <p className="text-[13px] text-muted-foreground">{client.contact}</p>
              ) : null}
              <p className="text-[11.5px] text-muted-foreground">Client depuis le {since}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button type="button" variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil size={13} strokeWidth={1.5} />
              Modifier
            </Button>
            <Button type="button" onClick={() => setNewAffaireOpen(true)}>
              <Plus size={13} strokeWidth={1.5} />
              Nouvelle affaire
            </Button>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
          <StatCard icon={Mail} label="Adresses email" value={String(client.emails.length)} />
          <StatCard icon={FileText} label="Affaires" value={String(affaires.length)} />
        </div>
        <nav aria-label="Onglets du client" className="-mb-px mt-5 flex items-center gap-1">
          {TABS.map((t) => {
            const to = t.segment === "" ? `/clients/${client.id}` : `/clients/${client.id}/${t.segment}`;
            return (
              <NavLink
                key={t.id}
                to={to}
                end={t.segment === ""}
                className={({ isActive }) =>
                  "inline-flex h-9 items-center px-3 text-[13px] border-b-2 -mb-px " +
                  (isActive
                    ? "border-primary font-medium text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground")
                }
              >
                {t.label}
                {t.id === "affaires" && affaires.length > 0 ? (
                  <span className="ml-1 text-[11px] tabular-nums text-muted-foreground">{affaires.length}</span>
                ) : null}
              </NavLink>
            );
          })}
        </nav>
        <EditClientDialog
          open={editOpen}
          client={client}
          onClose={() => setEditOpen(false)}
          onSaved={onReload}
        />
        <NewCaseDialog
          open={newAffaireOpen}
          defaultClientId={client.id}
          defaultClientName={client.name}
          onClose={() => setNewAffaireOpen(false)}
          onCreated={onReload}
        />
      </div>
    </div>
  );
}

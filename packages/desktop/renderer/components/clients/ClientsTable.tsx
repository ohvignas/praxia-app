import { Link, useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/common/Avatar";
import type { ClientDto } from "@/lib/api/clients";
import {
  clientAvatarTone,
  clientInitials,
  clientKindLabel,
  formatClientCity,
} from "@/lib/clients/display";

export interface ClientRow extends ClientDto {
  affairesCount: number;
}

export interface ClientsTableProps {
  clients: readonly ClientRow[];
}

export function ClientsTable({ clients }: ClientsTableProps) {
  const navigate = useNavigate();

  return (
    <Card className="p-0 overflow-hidden">
      <table className="w-full text-[13px]">
        <thead className="bg-muted/60 border-b border-border">
          <tr className="text-left text-[11.5px] font-medium text-muted-foreground uppercase tracking-wider">
            <th className="px-4 py-2.5 w-[40px]" />
            <th className="py-2.5">Client</th>
            <th className="py-2.5">Coordonnées</th>
            <th className="py-2.5">Ville</th>
            <th className="py-2.5 text-right pr-4">Affaires</th>
          </tr>
        </thead>
        <tbody>
          {clients.map((c) => {
            const city = formatClientCity(c);
            return (
              <tr
                key={c.id}
                onClick={() => navigate(`/clients/${c.id}`)}
                className="border-b border-border last:border-b-0 cursor-pointer hover:bg-muted/60"
              >
                <td className="px-4 py-3">
                  <Avatar initials={clientInitials(c.name)} tone={clientAvatarTone(c.name)} />
                </td>
                <td className="py-3">
                  {/* Lien : la fiche s'ouvre aussi au clavier (Tab puis Entrée). */}
                  <Link
                    to={`/clients/${c.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="font-medium text-foreground rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {c.name}
                  </Link>
                  <div className="text-[11.5px] text-muted-foreground">
                    {clientKindLabel(c.kind)}
                    {c.siret ? ` · SIRET ${c.siret}` : ""}
                  </div>
                </td>
                <td className="py-3 text-muted-foreground max-w-[220px]">
                  <div className="truncate">{c.phone ?? c.contact ?? "—"}</div>
                  {c.emails[0] && (
                    <div className="truncate text-[11.5px]">{c.emails[0]}</div>
                  )}
                </td>
                <td className="py-3 text-muted-foreground">{city ?? "—"}</td>
                <td className="py-3 pr-4 text-right tabular-nums text-foreground">
                  {c.affairesCount}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

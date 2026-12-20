import { useOutletContext } from "react-router-dom";
import { MapPin, Phone } from "lucide-react";
import { Card } from "@/components/ui/card";
import { PageContainer } from "@/components/common/PageContainer";
import { ClientIdentificationCard } from "@/components/clients/ClientIdentificationCard";
import { useProfile } from "@/hooks/useProfile";
import { formatClientCity } from "@/lib/clients/display";
import type { ClientDetailOutletContext } from "../ClientDetailRoute";

function dash(value: string | null | undefined): string {
  const t = value?.trim();
  return t ? t : "—";
}

export function ClientOverviewTab() {
  const { detail, reload } = useOutletContext<ClientDetailOutletContext>();
  const { client } = detail;
  const profile = useProfile();
  const cityLine = formatClientCity(client);
  const address = [client.address_line, cityLine].filter(Boolean).join(", ");
  const emails = client.emails.length > 0 ? client.emails.join(", ") : "—";

  return (
    <PageContainer className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-[15px] font-medium text-foreground">Identité</h2>
        <Card className="p-4">
          <dl className="grid gap-3 text-[13px] sm:grid-cols-2">
            <div>
              <dt className="text-[11.5px] font-medium uppercase tracking-wide text-muted-foreground">Téléphone</dt>
              <dd className="mt-0.5 flex items-center gap-1.5 text-foreground">
                <Phone size={13} strokeWidth={1.5} className="text-muted-foreground" />
                {dash(client.phone)}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] font-medium uppercase tracking-wide text-muted-foreground">Emails</dt>
              <dd className="mt-0.5 text-foreground">{emails}</dd>
            </div>
            {client.kind === "company" ? (
              <div>
                <dt className="text-[11.5px] font-medium uppercase tracking-wide text-muted-foreground">SIRET</dt>
                <dd className="mt-0.5 font-mono text-[12.5px] text-foreground">{dash(client.siret)}</dd>
              </div>
            ) : null}
            <div className="sm:col-span-2">
              <dt className="text-[11.5px] font-medium uppercase tracking-wide text-muted-foreground">Adresse</dt>
              <dd className="mt-0.5 flex items-start gap-1.5 text-foreground">
                <MapPin size={13} strokeWidth={1.5} className="mt-0.5 shrink-0 text-muted-foreground" />
                {dash(address)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[11.5px] font-medium uppercase tracking-wide text-muted-foreground">Notes internes</dt>
              <dd className="mt-0.5 whitespace-pre-wrap text-muted-foreground">{dash(client.notes)}</dd>
            </div>
          </dl>
        </Card>
      </section>

      <section className="space-y-3">
        <ClientIdentificationCard
          key={client.id}
          client={client}
          defaultVerifiedBy={profile.data?.display_name.trim() || undefined}
          onSaved={reload}
        />
      </section>
    </PageContainer>
  );
}

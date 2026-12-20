import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/common/EmptyState";
import { PageContainer } from "@/components/common/PageContainer";
import { listThreadsByClient, type MailThreadDto } from "@/lib/api/mail";
import type { ClientDetailOutletContext } from "../ClientDetailRoute";
import { messageUtilisateur } from "@/lib/api/user-message";

export function ClientMessagesTab() {
  const { detail } = useOutletContext<ClientDetailOutletContext>();
  const [threads, setThreads] = useState<MailThreadDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listThreadsByClient(detail.client.id)
      .then((r) => {
        if (!cancelled) setThreads(r.data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(messageUtilisateur(err, "Impossible de charger les messages."));
      });
    return () => {
      cancelled = true;
    };
  }, [detail.client.id]);

  if (error) {
    return (
      <PageContainer>
        <EmptyState icon={Mail} title="Messages indisponibles" description={error} />
      </PageContainer>
    );
  }

  if (threads === null) {
    return (
      <PageContainer aria-busy="true">
        <p className="text-[13px] text-muted-foreground">Chargement des messages…</p>
      </PageContainer>
    );
  }

  if (threads.length === 0) {
    return (
      <PageContainer>
        <EmptyState
          icon={Mail}
          title="Aucun fil lié"
          description="Aucun message n’est rattaché à ce client. Les emails dont l’expéditeur correspond aux adresses du profil sont liés automatiquement."
          action={
            <Button asChild variant="outline">
              <Link to="/messages">Ouvrir la messagerie</Link>
            </Button>
          }
        />
      </PageContainer>
    );
  }

  return (
    <PageContainer className="space-y-2">
      {threads.map((t) => (
        <Card key={t.id} className="p-4">
          <p className="text-[13px] font-medium text-foreground">{t.subject || "(sans objet)"}</p>
          <p className="text-[12px] text-muted-foreground">
            {t.from_addr ?? "—"}
            {t.last_message_at
              ? ` · ${new Date(t.last_message_at).toLocaleDateString("fr-FR")}`
              : ""}
          </p>
        </Card>
      ))}
    </PageContainer>
  );
}

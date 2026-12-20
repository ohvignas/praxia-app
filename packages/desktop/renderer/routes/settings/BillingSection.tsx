import { useEffect, useState, type ReactNode } from "react";
import { FileText, ExternalLink } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { Section2 } from "@/components/settings/Section2";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useMembers } from "@/hooks/useMembers";
import { useAccountIdentity } from "@/hooks/useAccountIdentity";
import { usePremium } from "@/hooks/usePremium";
import type { LicenseActivationResult } from "../../praxia-bridge.d";

const STATUS_LABEL: Record<string, string> = {
  active: "Actif",
  past_due: "Paiement en retard",
  canceled: "Résilié",
  unknown: "Inconnu",
};

function Row({ label, value, last }: { label: string; value: ReactNode; last?: boolean }) {
  return (
    <div
      className={
        "px-5 py-3.5 flex items-center justify-between gap-4 " +
        (last ? "" : "border-b border-border")
      }
    >
      <span className="text-[12.5px] text-muted-foreground">{label}</span>
      <span className="text-[13px] text-foreground">{value}</span>
    </div>
  );
}

export function BillingSection() {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const account = useAccountIdentity();
  const members = useMembers();
  const { premium } = usePremium();
  const [license, setLicense] = useState<LicenseActivationResult | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(bridge?.getLicenseStatus));

  useEffect(() => {
    if (!bridge?.getLicenseStatus) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    bridge
      .getLicenseStatus()
      .then((res) => {
        if (!cancelled) setLicense(res);
      })
      .catch((err: unknown) => {
        console.warn("[BillingSection] getLicenseStatus failed:", err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  const openBilling = () => {
    void bridge?.openPortal?.("/compte");
  };

  // Hors Electron (dev navigateur) : pas de licence native — empty-state honnête.
  if (!bridge?.getLicenseStatus) {
    return (
      <EmptyState
        icon={FileText}
        title="Abonnement indisponible"
        description="Disponible dans l'application Praxia installée sur votre Mac."
      />
    );
  }

  if (loading) {
    return <p className="text-sm text-muted-foreground">Chargement…</p>;
  }

  const status = license?.status ?? "unknown";
  const statusLabel = STATUS_LABEL[status] ?? status;
  const isActive = status === "active";
  const seatsUsed = members.error ? null : members.data.length;

  return (
    <>
      <Section2
        title="Abonnement"
        description="Géré sur votre compte praxia.illith.com. Les détails ci-dessous reflètent la licence active sur ce Mac."
      >
        <Card className="p-0 overflow-hidden">
          <Row label="Plan" value={<Badge variant={premium ? "secondary" : "outline"}>{premium ? "Premium" : "Standard"}</Badge>} />
          <Row
            label="Statut"
            value={<Badge variant={isActive ? "secondary" : "outline"}>{statusLabel}</Badge>}
          />
          {license?.seat !== undefined && <Row label="Siège" value={`Siège n° ${license.seat}`} />}
          <Row
            label="Mises à jour"
            value={license?.updatesAllowed ? "Incluses" : "Suspendues (abonnement à régulariser)"}
          />
          {account.identity?.email && <Row label="Compte" value={account.identity.email} last />}
        </Card>
        {!isActive && (
          <p className="text-[12.5px] text-amber-600 dark:text-amber-500">
            Votre abonnement n'est pas actif. Régularisez le paiement sur le portail pour rétablir les mises à jour.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => void bridge?.openPortal?.("/compte")}>
            Acheter un siège
          </Button>
          {!premium && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void bridge?.openPortal?.("/compte")}
            >
              Passer à Premium
            </Button>
          )}
        </div>
      </Section2>

      <Section2
        title="Sièges"
        description="Chaque siège est un abonnement annuel et donne une licence à un membre. L'achat se fait sur le portail sécurisé."
      >
        <Card>
          <div className="px-5 py-4 text-[13.5px] text-foreground">
            {seatsUsed === null ? (
              <span className="text-muted-foreground">Nombre de sièges indisponible pour le moment.</span>
            ) : (
              <>
                <span className="font-medium">{seatsUsed}</span> siège{seatsUsed > 1 ? "s" : ""} utilisé
                {seatsUsed > 1 ? "s" : ""}
              </>
            )}
          </div>
        </Card>
        <Button type="button" size="sm" onClick={() => void bridge?.openPortal?.("/compte")}>
          <ExternalLink strokeWidth={1.5} />
          Acheter un siège
        </Button>
      </Section2>

      <Section2
        title="Facturation & paiement"
        description="Méthode de paiement, factures et ajout de sièges se gèrent sur le portail sécurisé."
      >
        <Button type="button" variant="outline" size="sm" onClick={openBilling}>
          <ExternalLink strokeWidth={1.5} />
          Gérer la facturation sur praxia.illith.com
        </Button>
      </Section2>
    </>
  );
}

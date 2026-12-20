import { ShieldCheck, ShieldAlert } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { StatCard } from "@/components/common/StatCard";
import { StatCardSkeleton } from "@/components/common/StatCardSkeleton";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { PageContainer } from "@/components/common/PageContainer";
import { useComplianceScore } from "@/hooks/useComplianceScore";
import { complianceAccent, isComplianceEvaluated } from "@/lib/compliance";

const PERIOD_LABELS: Record<string, string> = {
  day: "sur 24 h",
  week: "cette semaine",
  month: "ce mois",
};

// Friendly French labels for known breakdown signals; unknown keys are
// humanized (snake/kebab → words) so new server signals still render.
const SIGNAL_LABELS: Record<string, string> = {
  pii: "Données personnelles (PII)",
  pii_detection: "Données personnelles (PII)",
  audit: "Chaîne d'audit",
  audit_chain: "Chaîne d'audit",
  firewall: "Pare-feu sortant",
  outbound_firewall: "Pare-feu sortant",
  jurisdiction_coverage: "Couverture juridictionnelle",
};

export function signalLabel(key: string): string {
  return SIGNAL_LABELS[key] ?? key.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function ConformityTab() {
  const { data, loading, error } = useComplianceScore();

  const breakdownEntries = data ? Object.entries(data.breakdown) : [];

  return (
    <PageContainer role="tabpanel" aria-labelledby="case-tab-conformity">
      {loading ? (
        <div className="grid grid-cols-4 gap-3" aria-busy="true">
          <StatCardSkeleton />
        </div>
      ) : error ? (
        <EmptyState
          icon={ShieldAlert}
          title="Score de conformité indisponible"
          description="Impossible de récupérer le score de conformité du cabinet. Réessayez plus tard."
        />
      ) : data && !isComplianceEvaluated(data) ? (
        <EmptyState
          icon={ShieldCheck}
          title="Conformité non évaluée"
          description="Ce contrôle vérifie la protection des données personnelles, le journal des actions et le blocage des envois vers Internet. Aucun contrôle n'a encore été mesuré pour ce cabinet."
        />
      ) : data ? (
        <>
          <div className="grid grid-cols-4 gap-3">
            <StatCard
              icon={ShieldCheck}
              label="Score de conformité"
              value={String(data.score)}
              detail={PERIOD_LABELS[data.period] ?? data.period}
              accent={complianceAccent(data.score)}
            />
          </div>

          {breakdownEntries.length > 0 ? (
            <Panel>
              <PanelHeader
                title="Détail par signal"
                description="Contribution de chaque contrôle de conformité."
              />
              <div className="divide-y divide-border">
                {breakdownEntries.map(([key, value]) => (
                  <div key={key} className="flex items-center justify-between px-5 py-3">
                    <span className="text-[13px] text-foreground">
                      {signalLabel(key)}
                    </span>
                    <span className="text-[13px] font-medium tabular-nums text-foreground">
                      {value}
                    </span>
                  </div>
                ))}
              </div>
            </Panel>
          ) : (
            <EmptyState
              icon={ShieldCheck}
              title="Aucun détail de conformité"
              description="Le score global est disponible, mais aucun signal détaillé n'est encore remonté pour ce cabinet."
            />
          )}
        </>
      ) : null}
    </PageContainer>
  );
}

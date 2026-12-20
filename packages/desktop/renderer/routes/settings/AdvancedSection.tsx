import { Database } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Section2 } from "@/components/settings/Section2";
import { RowToggle } from "@/components/settings/RowToggle";
import { DangerReset } from "@/components/settings/DangerReset";
import { useTelemetryConsent } from "@/hooks/useTelemetryConsent";

export function AdvancedSection() {
  const { consent, setConsent } = useTelemetryConsent();
  return (
    <>
      <Section2
        title="Télémétrie & diagnostics"
        description="Praxia ne collecte rien par défaut. Activez seulement si vous souhaitez nous aider."
      >
        <Card className="p-0 overflow-hidden">
          {/* Only the telemetry-consent row is genuinely wired. The former crash-report,
              model-improvement, journals, export and developer-mode controls had no real
              backend and were removed rather than shown as inert switches. */}
          <RowToggle
            icon={Database}
            tone="zinc"
            title="Métriques d'usage anonymisées"
            description="Compteurs sans contenu : nombre d'écrans visités, durée moyenne par affaire. Aucune donnée client."
            value={consent}
            onToggle={() => setConsent(!consent)}
            last
          />
        </Card>
      </Section2>

      <DangerReset />
    </>
  );
}

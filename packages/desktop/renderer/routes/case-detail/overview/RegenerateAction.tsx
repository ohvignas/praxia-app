import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";

/**
 * « Régénérer » d'une carte d'analyse : remplace un texte peut-être déjà relu, donc confirmation d'abord.
 * `subject` : « la synthèse », « les forces et faiblesses »…
 */
export function RegenerateAction({ subject, onRegenerate }: { subject: string; onRegenerate: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="-mr-1 inline-flex min-h-6 items-center gap-1 rounded-md px-1 text-[12px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
        aria-label={`Régénérer ${subject}`}
        title={`Régénérer ${subject}`}
      >
        <RefreshCw size={12} strokeWidth={1.5} />
        Régénérer
      </button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Régénérer ${subject} ?`}
        description="Le texte actuel sera remplacé par une nouvelle version rédigée à partir des pièces de l'affaire."
        confirmLabel="Régénérer"
        onConfirm={onRegenerate}
      />
    </>
  );
}

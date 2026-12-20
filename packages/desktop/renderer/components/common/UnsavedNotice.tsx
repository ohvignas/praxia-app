import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Mention discrète : une génération affichée n'a pas été enregistrée dans la base chiffrée. */
export function UnsavedNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="status" className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
      <AlertTriangle size={12} strokeWidth={1.5} className="shrink-0 text-warning" aria-hidden="true" />
      <span>Non enregistré.</span>
      <Button
        type="button"
        variant="link"
        size="sm"
        onClick={onRetry}
        aria-label="Réessayer l'enregistrement"
        className="h-auto p-0 text-[12px]"
      >
        Réessayer
      </Button>
    </div>
  );
}

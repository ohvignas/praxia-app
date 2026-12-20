import { Sparkles } from "lucide-react";
import { Separator } from "@/components/ui/separator";

/**
 * Marqueur discret signalant qu'une partie de la conversation a ete resumee
 * pour tenir dans le contexte du modele local. Clic -> voir le resume.
 */
export function CompactionMarker({ onView }: { onView: () => void }) {
  return (
    <div className="my-4 flex items-center gap-3" data-testid="compaction-marker">
      <Separator className="flex-1" />
      <button
        type="button"
        onClick={onView}
        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <Sparkles className="size-3" strokeWidth={1.5} />
        Début de la conversation résumé pour que l&apos;assistant reste rapide
      </button>
      <Separator className="flex-1" />
    </div>
  );
}

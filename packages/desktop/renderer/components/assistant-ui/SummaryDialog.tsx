import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { getThreadSummary } from "@/lib/agent/threads-api";

type LoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; text: string }
  | { status: "unavailable" };

/**
 * Dialog affichant le résumé glissant du fil courant (compaction de contexte).
 * Fetche via `getThreadSummary` à l'ouverture. Ne fetche pas si `threadId` est
 * inconnu — affiche directement « Résumé indisponible ».
 */
export function SummaryDialog({
  open,
  onOpenChange,
  threadId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  threadId: string | undefined;
}) {
  const [state, setState] = useState<LoadState>({ status: "idle" });

  useEffect(() => {
    if (!open) return;

    if (!threadId) {
      setState({ status: "unavailable" });
      return;
    }

    setState({ status: "loading" });
    let cancelled = false;

    getThreadSummary(threadId)
      .then((res) => {
        if (cancelled) return;
        if (res.summary) {
          setState({ status: "done", text: res.summary });
        } else {
          setState({ status: "unavailable" });
        }
      })
      .catch(() => {
        if (!cancelled) setState({ status: "unavailable" });
      });

    return () => {
      cancelled = true;
    };
  }, [open, threadId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Résumé de la conversation</DialogTitle>
        </DialogHeader>

        <div className="min-h-[6rem] py-1">
          {state.status === "loading" && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
              Chargement du résumé…
            </div>
          )}
          {state.status === "done" && (
            <p className="whitespace-pre-wrap text-sm text-foreground leading-relaxed">
              {state.text}
            </p>
          )}
          {(state.status === "unavailable" || state.status === "idle") && (
            <p className="text-sm text-muted-foreground">
              Résumé indisponible pour cette conversation.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            data-testid="summary-dialog-close"
          >
            Fermer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

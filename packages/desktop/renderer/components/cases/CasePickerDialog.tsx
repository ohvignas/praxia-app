import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NewCaseDialog } from "@/components/cases/NewCaseDialog";
import { useCases } from "@/hooks/useCases";

export interface CasePickerDialogProps {
  open: boolean;
  onClose: () => void;
  onPick: (caseId: string) => void;
}

/** Choix d'une affaire avant d'y importer des pièces ; sans affaire, ouvre la création. */
export function CasePickerDialog({ open, onClose, onPick }: CasePickerDialogProps) {
  const cases = useCases();
  const [newCaseOpen, setNewCaseOpen] = useState(false);

  function closeAll() {
    setNewCaseOpen(false);
    onClose();
  }

  return (
    <>
      <Dialog open={open && !newCaseOpen} onOpenChange={(next) => !next && closeAll()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Choisir une affaire</DialogTitle>
            <DialogDescription>Les pièces seront ajoutées à l'affaire choisie.</DialogDescription>
          </DialogHeader>
          {cases.loading ? (
            <p className="text-[13px] text-muted-foreground">Chargement des affaires…</p>
          ) : cases.error ? (
            <div className="space-y-3">
              <p role="alert" className="text-[13px] text-foreground">
                Impossible de charger les affaires.
              </p>
              <Button type="button" variant="outline" onClick={cases.reload}>
                Réessayer
              </Button>
            </div>
          ) : cases.data.length === 0 ? (
            <div className="space-y-3">
              <p className="text-[13px] text-foreground">Créez d'abord une affaire.</p>
              <Button type="button" onClick={() => setNewCaseOpen(true)}>
                Nouvelle affaire
              </Button>
            </div>
          ) : (
            <ul className="max-h-72 space-y-1 overflow-y-auto">
              {cases.data.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onPick(c.id)}
                    className="w-full rounded-md px-3 py-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="block text-[13.5px] font-medium text-foreground">{c.ref}</span>
                    <span
                      className="line-clamp-2 block text-[12px] text-muted-foreground"
                      title={`${c.client}${c.matter ? ` · ${c.matter}` : ""}`}
                    >
                      {c.client}
                      {c.matter ? ` · ${c.matter}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
      <NewCaseDialog open={open && newCaseOpen} onClose={closeAll} />
    </>
  );
}

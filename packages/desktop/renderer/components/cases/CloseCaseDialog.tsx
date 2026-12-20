import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface CloseCaseValues {
  closure_reason?: string;
  retain_until?: string;
}

export interface CloseCaseDialogProps {
  open: boolean;
  onConfirm: (values: CloseCaseValues) => Promise<void> | void;
  onClose: () => void;
}

/** Clôture d'une affaire : motif libre et date de conservation, sans valeur par défaut. */
export function CloseCaseDialog({ open, onConfirm, onClose }: CloseCaseDialogProps) {
  const [reason, setReason] = useState("");
  const [retainUntil, setRetainUntil] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Champs vierges à chaque ouverture (pas de valeurs d'une autre affaire).
  useEffect(() => {
    if (open) {
      setReason("");
      setRetainUntil("");
    }
  }, [open]);

  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    const values: CloseCaseValues = {
      ...(reason.trim() ? { closure_reason: reason.trim() } : {}),
      ...(retainUntil ? { retain_until: retainUntil } : {}),
    };
    try {
      await onConfirm(values);
      setReason("");
      setRetainUntil("");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !submitting && onClose()}>
      <DialogContent className="max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="text-[14px] font-medium">Clôturer l'affaire</DialogTitle>
          <DialogDescription className="text-[12px]">
            Indiquez le motif et jusqu'à quand le dossier doit être conservé.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="close-case-reason">Motif de clôture</Label>
            <Input
              id="close-case-reason"
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="close-case-retain">Conserver le dossier jusqu'au</Label>
            <Input
              id="close-case-retain"
              type="date"
              min={today}
              value={retainUntil}
              onChange={(e) => setRetainUntil(e.target.value)}
              aria-describedby="close-case-retain-help"
            />
            <p id="close-case-retain-help" className="text-[12px] text-muted-foreground">
              Durée à fixer selon vos obligations de conservation.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
              Annuler
            </Button>
            <Button type="submit" disabled={submitting}>
              Clôturer l'affaire
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

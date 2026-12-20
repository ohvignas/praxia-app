import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Confirmation avant une action qui efface ou remplace (supprimer une pièce, une conversation, régénérer un
 * brouillon). Remplace `window.confirm`, illisible au lecteur d'écran et hors du style de l'application.
 * `onConfirm` peut être asynchrone : les boutons restent inactifs pendant l'action ; un échec laisse le dialogue
 * ouvert avec `failureMessage`.
 */
export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  /** Bouton rouge pour une suppression. */
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  failureMessage?: string;
  /** Libellé du bouton qui renonce à l'action (« Annuler » par défaut). */
  cancelLabel?: string;
  /** Confirmation qui interrompt une saisie : annoncée comme une alerte (role="alertdialog"). */
  alert?: boolean;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive = false,
  onConfirm,
  failureMessage = "L'opération n'a pas abouti. Réessayez.",
  cancelLabel = "Annuler",
  alert = false,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const close = (next: boolean) => {
    if (busy) return;
    if (!next) setFailed(false);
    onOpenChange(next);
  };

  const confirm = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await onConfirm();
      setBusy(false);
      onOpenChange(false);
    } catch {
      setBusy(false);
      setFailed(true);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent {...(alert ? { role: "alertdialog" } : {})}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {failed && (
          <p role="alert" className="text-[13px] text-destructive">
            {failureMessage}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => close(false)}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={() => void confirm()}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

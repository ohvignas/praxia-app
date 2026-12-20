import { useCallback, useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";

/**
 * Garde-fou des formulaires longs : Échap, un clic à côté ou « Annuler » ne vident plus une saisie
 * modifiée sans le demander. Sans modification, la fermeture reste immédiate.
 */
export function useDiscardGuard(dirty: boolean, discard: () => void): {
  requestClose: () => void;
  discardDialog: ReactNode;
} {
  const [asking, setAsking] = useState(false);
  const requestClose = useCallback(() => {
    if (dirty) setAsking(true);
    else discard();
  }, [dirty, discard]);

  const discardDialog = (
    <ConfirmDialog
      open={asking}
      onOpenChange={setAsking}
      alert
      title="Abandonner la saisie ?"
      description="Ce que vous avez saisi dans ce formulaire sera perdu."
      confirmLabel="Abandonner la saisie"
      cancelLabel="Continuer la saisie"
      destructive
      onConfirm={discard}
    />
  );
  return { requestClose, discardDialog };
}

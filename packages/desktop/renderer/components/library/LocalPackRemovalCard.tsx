import { useCallback, useEffect, useState } from "react";
import { HardDrive, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { LocalLegalPackRemovalStatus } from "../../praxia-bridge.d";
import { formatBytes } from "../../../electron/format-units";

/** Taille lisible : Go au-dessus d'un Go, Mo en dessous. */
export function formatFreedSpace(bytes: number): string {
  return formatBytes(bytes);
}

/**
 * Ancienne bibliothèque locale encore sur le disque alors que la recherche se fait en ligne : propose de libérer
 * l'espace. JAMAIS automatique : un clic, puis une confirmation explicite. Le chemin supprimé est résolu et vérifié
 * par le processus principal ; cet écran n'envoie aucun chemin. Ne rend rien s'il n'y a pas de pack local.
 */
export function LocalPackRemovalCard() {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const [status, setStatus] = useState<LocalLegalPackRemovalStatus | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [freed, setFreed] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  /** Dossiers déjà effacés quand la suppression a été interrompue (0 : rien n'a été effacé). */
  const [partial, setPartial] = useState(0);

  const load = useCallback(() => {
    void bridge
      ?.getLocalLegalPackRemovalStatus?.()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, [bridge]);
  useEffect(load, [load]);

  async function remove() {
    if (!bridge?.removeLocalLegalPack) return;
    setRemoving(true);
    setFailed(false);
    setPartial(0);
    try {
      const result = await bridge.removeLocalLegalPack();
      if (result.status === "removed") setFreed(result.bytes);
      else {
        setFailed(true);
        setPartial(result.status === "refused" && result.alreadyRemoved ? result.alreadyRemoved : 0);
      }
    } catch {
      setFailed(true);
    } finally {
      setRemoving(false);
      setConfirming(false);
      load();
    }
  }

  if (freed !== null) {
    return (
      <Card className="mt-4 px-5 py-4 text-[12.5px] text-muted-foreground" role="status">
        Bibliothèque locale supprimée : {formatFreedSpace(freed)} libérés sur ce Mac.
      </Card>
    );
  }
  if (status === null || !status.present) return null;

  const size = formatFreedSpace(status.bytes);

  return (
    <Card className="mt-4 px-5 py-4">
      <div className="flex items-start gap-4">
        <HardDrive size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-[13px] font-medium text-foreground">Ancienne bibliothèque locale : {size} sur ce Mac</p>
          {status.canRemove ? (
            <p className="text-[11.5px] text-muted-foreground">
              Elle n&apos;est plus utilisée : la recherche juridique se fait en ligne. Vous pouvez la supprimer pour
              libérer de l&apos;espace.
            </p>
          ) : status.reason === "pack_still_used" ? (
            <p className="text-[11.5px] text-muted-foreground">
              Elle est encore utilisée pour la recherche juridique sur ce poste : la suppression n&apos;est pas proposée.
            </p>
          ) : (
            <p className="text-[11.5px] text-muted-foreground">
              La suppression n&apos;est pas proposée tant que la recherche en ligne ne fonctionne pas sur ce poste
              (connexion et licence Praxia active).
            </p>
          )}
          {failed ? (
            <p className="text-[11.5px] text-destructive" role="alert">
              La bibliothèque locale n&apos;a pas été supprimée entièrement. Vos affaires et vos pièces ne sont pas touchées ; réessayez plus tard.
              {partial > 0 ? ` ${partial} ${partial > 1 ? "parties de la bibliothèque avaient déjà été supprimées" : "partie de la bibliothèque avait déjà été supprimée"} avant l'interruption.` : ""}
            </p>
          ) : null}
        </div>
        {status.canRemove ? (
          <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
            <Trash2 size={12} strokeWidth={1.5} /> Supprimer…
          </Button>
        ) : null}
      </div>

      <Dialog open={confirming} onOpenChange={(open) => (removing ? undefined : setConfirming(open))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Supprimer la bibliothèque locale ?</DialogTitle>
            <DialogDescription>
              {size} seront libérés sur ce Mac. Cette suppression est définitive.
            </DialogDescription>
          </DialogHeader>
          <ul className="list-disc space-y-1.5 pl-5 text-[12.5px] text-muted-foreground">
            <li>Seule la bibliothèque juridique téléchargée est supprimée. Vos affaires, vos pièces et la base de votre cabinet ne sont pas touchées.</li>
            <li>
              Après suppression, la recherche juridique passe uniquement par la bibliothèque en ligne : sans connexion
              ou sans licence active, aucune recherche juridique n&apos;est possible.
            </li>
            <li>
              Revenir à une bibliothèque locale ne sera plus possible sans la retélécharger en entier, même si la
              bibliothèque en ligne est désactivée sur ce poste.
            </li>
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={removing}>
              Annuler
            </Button>
            <Button variant="destructive" onClick={() => void remove()} disabled={removing}>
              {removing ? <Loader2 size={14} strokeWidth={1.5} className="animate-spin" /> : null}
              Supprimer définitivement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

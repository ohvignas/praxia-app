import { useEffect, useRef, useState } from "react";
import { MoreHorizontal, Pencil, Trash2, FolderOpen, FileText } from "lucide-react";
import { deleteCase } from "@/lib/api/cases";
import { emitCasesChanged } from "@/lib/cases/cases-events";

export interface CaseActionsMenuProps {
  caseId: string;
  onOpen?: () => void;
  onEdit: () => void;
  /** Fiche de l'affaire seulement : ouvre « Rédiger depuis un modèle ». */
  onDraftFromTemplate?: () => void;
  onDeleted?: () => void;
}

export function CaseActionsMenu({ caseId, onOpen, onEdit, onDraftFromTemplate, onDeleted }: CaseActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setConfirming(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  async function doDelete() {
    if (busy) return;
    setBusy(true);
    try {
      await deleteCase(caseId);
      setOpen(false);
      setConfirming(false);
      emitCasesChanged();
      onDeleted?.();
    } catch {
      /* error: keep dropdown open so user can retry or cancel */
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        aria-label="Options de l'affaire"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
          setConfirming(false);
        }}
        className="size-7 grid place-items-center rounded-md hover:bg-muted text-muted-foreground"
      >
        <MoreHorizontal size={14} strokeWidth={1.5} />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Actions de l'affaire"
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-md border border-border bg-card shadow-lg py-1"
        >
          {onOpen && (
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onOpen(); }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-foreground hover:bg-muted">
              <FolderOpen size={14} strokeWidth={1.5} /> Ouvrir
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onEdit(); }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-foreground hover:bg-muted">
            <Pencil size={14} strokeWidth={1.5} /> Modifier
          </button>
          {onDraftFromTemplate && (
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onDraftFromTemplate(); }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-foreground hover:bg-muted">
              <FileText size={14} strokeWidth={1.5} /> Rédiger depuis un modèle
            </button>
          )}
          {!confirming ? (
            <button type="button" role="menuitem" onClick={() => setConfirming(true)}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-destructive hover:bg-destructive/10">
              <Trash2 size={14} strokeWidth={1.5} /> Supprimer
            </button>
          ) : (
            <div className="px-3 py-2 border-t border-border">
              <p className="text-[12px] text-muted-foreground mb-2">Supprimer définitivement cette affaire ?</p>
              <button type="button" disabled={busy} onClick={doDelete}
                autoFocus
                aria-label="Confirmer la suppression définitive de l'affaire"
                className="w-full h-8 rounded-md bg-destructive text-destructive-foreground text-[12.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:cursor-not-allowed">
                {busy ? "Suppression…" : "Confirmer la suppression"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

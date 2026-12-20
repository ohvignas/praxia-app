import { BookOpen, X } from "lucide-react";

import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useLibraryUpdate } from "@/hooks/useLibraryUpdate";

import { LibraryChangelog } from "./LibraryChangelog";

/**
 * Bandeau (écran Bibliothèque) annonçant une NOUVELLE version du corpus juridique,
 * avec le détail des nouveautés repliable + une vue « en grand » (Sheet). Se ferme
 * via la croix (persistée → pas de ré-affichage de la même version). Rendu `null`
 * tant qu'il n'y a pas de nouvelle version non fermée.
 */
export function LibraryUpdateBanner() {
  const { version, releaseNotes, expanded, setExpanded, dismiss, visible } = useLibraryUpdate();
  if (!visible || version === null) return null;

  const totals = releaseNotes?.totals;

  return (
    <div
      role="status"
      className="border-b border-border bg-muted/40 px-4 py-2.5"
    >
      <div className="flex items-start gap-3">
        <BookOpen size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-semibold text-foreground">
              Bibliothèque juridique mise à jour
            </span>
            <StatusBadge tone="info">v{version}</StatusBadge>
            {totals && (
              <span className="text-[12.5px] text-muted-foreground">
                +{totals.added} ajouts · {totals.updated} mises à jour · −{totals.removed} retraits
              </span>
            )}
          </div>
          <details className="mt-1.5">
            <summary className="cursor-pointer list-none text-[12.5px] font-medium text-muted-foreground hover:text-foreground">
              Voir le détail des nouveautés
            </summary>
            <div className="mt-2">
              <LibraryChangelog notes={releaseNotes} />
            </div>
          </details>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => setExpanded(true)}>
            Ouvrir en grand
          </Button>
          <button
            type="button"
            aria-label="Fermer"
            onClick={dismiss}
            className="rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X size={15} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <Sheet open={expanded} onOpenChange={setExpanded}>
        <SheetContent className="w-[420px] overflow-y-auto sm:max-w-[420px]">
          <SheetHeader>
            <SheetTitle>Nouveautés de la bibliothèque · v{version}</SheetTitle>
          </SheetHeader>
          <div className="mt-4">
            <LibraryChangelog notes={releaseNotes} />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

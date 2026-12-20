import { useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronRight, ChevronDown } from "lucide-react";
import { TocRailSkeleton } from "@/components/library/TocRailSkeleton";
import { useLazyToc } from "@/hooks/useLazyToc";
import { flattenVisible } from "@/lib/legal-library/lazy-tree";
import { LibraryReader } from "@/components/library/LibraryReader";
import { LibraryBrowseWelcome } from "@/components/library/LibraryBrowseWelcome";

/** Titre statique du rail (UI, pas de la donnée). */
const TOC_TITLE = "Sommaire";

export interface LibraryBrowseTabProps {
  /** Juridiction du pack installé (scope du sommaire). */
  jurisdictionId: string;
}

/**
 * Onglet « Parcourir » : sommaire virtualisé (lazy-expand) à gauche, lecteur de
 * document à droite. Extrait du rail historique de `LibraryRoute`.
 */
export function LibraryBrowseTab({ jurisdictionId }: LibraryBrowseTabProps) {
  const { nodes, onToggle } = useLazyToc(jurisdictionId);
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null);

  const railRef = useRef<HTMLDivElement>(null);
  const rows = flattenVisible(nodes);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => railRef.current,
    estimateSize: () => 30,
    overscan: 12,
  });

  // Auto-scroll le document sélectionné dans le rail (orientation).
  useEffect(() => {
    if (selectedDocumentId === null) return;
    const idx = rows.findIndex((r) => r.id === selectedDocumentId);
    if (idx >= 0) virtualizer.scrollToIndex(idx, { align: "center" });
  }, [selectedDocumentId, rows, virtualizer]);

  return (
    <div className="flex flex-1 min-h-[640px]">
      {/* Rail sommaire */}
      <aside className="w-[280px] border-r border-border bg-muted/40 flex flex-col shrink-0">
        <div ref={railRef} className="flex-1 overflow-y-auto p-2">
          <div className="px-2 pt-2 pb-1.5 text-[10.5px] font-semibold tracking-wider uppercase text-muted-foreground">
            {TOC_TITLE}
          </div>
          {rows.length === 0 ? (
            <TocRailSkeleton />
          ) : (
            <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
              {virtualizer.getVirtualItems().map((vi) => {
                const row = rows[vi.index]!;
                const isActive = row.id === selectedDocumentId;
                return (
                  <div
                    key={row.pathKey}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${vi.start}px)`,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => (row.hasChildren ? onToggle(row) : setSelectedDocumentId(row.id))}
                      style={{ paddingLeft: 8 + row.depth * 12 }}
                      className={`flex w-full items-center gap-1 pr-2 py-1.5 rounded-md text-left text-[12.5px] hover:bg-muted ${
                        isActive
                          ? "bg-muted text-foreground"
                          : "text-foreground"
                      }`}
                    >
                      {row.hasChildren ? (
                        row.expanded ? (
                          <ChevronDown size={13} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
                        ) : (
                          <ChevronRight size={13} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
                        )
                      ) : (
                        <span className="inline-block w-[13px] shrink-0" />
                      )}
                      <span className="truncate">{row.title}</span>
                      {row.articleNumber && (
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          · art. {row.articleNumber}
                        </span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Lecteur */}
      {selectedDocumentId !== null ? (
        <LibraryReader
          jurisdictionId={jurisdictionId}
          documentId={selectedDocumentId}
          onClose={() => setSelectedDocumentId(null)}
        />
      ) : (
        <div className="flex flex-1 items-start justify-center overflow-y-auto">
          <LibraryBrowseWelcome
            jurisdictionId={jurisdictionId}
            onOpenArticle={(id) => setSelectedDocumentId(id)}
          />
        </div>
      )}
    </div>
  );
}

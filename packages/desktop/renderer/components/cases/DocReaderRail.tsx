import { FileText } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { PieceFixture } from "@/lib/fixtures/case-pieces";

interface DocReaderRailProps {
  pieces: readonly PieceFixture[];
  caseId: string;
  activeDocId: string;
}

export function DocReaderRail({ pieces, caseId, activeDocId }: DocReaderRailProps) {
  const navigate = useNavigate();

  return (
    <aside className="w-[240px] border-r border-border bg-background flex flex-col shrink-0 min-h-0">
      {/* Rail header */}
      <div className="h-12 px-3 flex items-center justify-between shrink-0 border-b border-border">
        <span className="text-[12.5px] font-semibold text-foreground tracking-tight">
          Pièces&nbsp;·&nbsp;{pieces.length}
        </span>
      </div>

      {/* Scrollable doc list */}
      <div className="flex-1 overflow-y-auto py-1.5 px-1.5 space-y-0.5">
        {pieces.map((piece) => {
          const isActive = piece.docId === activeDocId;
          const IconComponent = piece.category.icon ?? FileText;
          return (
            <button
              key={piece.docId}
              type="button"
              onClick={() => navigate(`/cases/${caseId}/pieces/${piece.docId}`)}
              className={[
                "w-full text-left rounded-md px-2 py-2 flex items-start gap-2 transition-colors",
                isActive
                  ? "bg-muted"
                  : "hover:bg-muted/70",
              ].join(" ")}
              aria-current={isActive ? "page" : undefined}
            >
              <span className="mt-0.5 shrink-0 text-muted-foreground">
                <IconComponent size={13} strokeWidth={1.5} />
              </span>
              <span className="flex flex-col min-w-0">
                <span className="text-[12.5px] font-medium text-foreground truncate leading-tight">
                  {piece.name}
                </span>
                <span className="text-[10.5px] text-muted-foreground mt-0.5 truncate">
                  {piece.type}
                  {piece.volume ? ` · ${piece.volume}` : ""}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}

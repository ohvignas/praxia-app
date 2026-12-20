import { KanbanSquare, List } from "lucide-react";
import { cn } from "@/lib/cn";

export type AffairesViewMode = "list" | "kanban";

export interface AffairesViewToggleProps {
  view: AffairesViewMode;
  onChange: (view: AffairesViewMode) => void;
}

export function AffairesViewToggle({ view, onChange }: AffairesViewToggleProps) {
  return (
    <div className="inline-flex rounded-md border border-border bg-background p-0.5">
      <button
        type="button"
        aria-label="Vue kanban"
        aria-pressed={view === "kanban"}
        onClick={() => onChange("kanban")}
        className={cn(
          "flex size-7 items-center justify-center rounded transition-colors",
          view === "kanban"
            ? "bg-muted text-foreground"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <KanbanSquare size={15} strokeWidth={1.5} />
      </button>
      <button
        type="button"
        aria-label="Vue liste"
        aria-pressed={view === "list"}
        onClick={() => onChange("list")}
        className={cn(
          "flex size-7 items-center justify-center rounded transition-colors",
          view === "list"
            ? "bg-muted text-foreground"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <List size={15} strokeWidth={1.5} />
      </button>
    </div>
  );
}

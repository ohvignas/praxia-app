import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

export interface TocBranchProps {
  label: string;
  depth?: number;
  expanded?: boolean | undefined;
  children?: ReactNode;
}

export function TocBranch({ label, depth = 0, expanded, children }: TocBranchProps) {
  return (
    <div>
      <button
        type="button"
        aria-expanded={expanded ? "true" : "false"}
        className="w-full h-7 px-1.5 flex items-center gap-1.5 rounded text-[12px] text-foreground hover:bg-muted/60 text-left"
        style={{ paddingLeft: 6 + depth * 12 }}
      >
        <ChevronRight
          size={10}
          strokeWidth={1.5}
          className={"text-muted-foreground shrink-0 " + (expanded ? "rotate-90" : "")}
        />
        <span className="truncate">{label}</span>
      </button>
      {expanded && children}
    </div>
  );
}

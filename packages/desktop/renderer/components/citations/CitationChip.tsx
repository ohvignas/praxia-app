import { FileText } from "lucide-react";
import { badgeVariants } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";

export interface CitationChipProps {
  label: string;
  page?: string;
  onOpen?: () => void;
  /** Si défini, la pastille n'est pas cliquable et affiche cette raison. */
  unavailableReason?: string;
}

/** Renvoi vers une pièce citée (DESIGN.md §5 `CitationChip`). */
export function CitationChip({ label, page, onOpen, unavailableReason }: CitationChipProps) {
  const unavailable = unavailableReason !== undefined;
  const tip = unavailable ? unavailableReason : `${label}${page ? ` · p. ${page}` : ""}`;
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`Ouvrir la pièce ${label}${page ? `, page ${page}` : ""}`}
            aria-disabled={unavailable ? true : undefined}
            title={unavailable ? unavailableReason : undefined}
            onClick={unavailable ? undefined : onOpen}
            className={cn(
              badgeVariants({ variant: "outline" }),
              "mx-0.5 inline-flex min-h-6 max-w-[min(220px,100%)] items-center gap-1 px-1.5 py-0 align-baseline font-mono text-xs font-normal tabular-nums",
              unavailable ? "cursor-not-allowed text-muted-foreground" : "cursor-pointer hover:bg-muted",
            )}
          >
            <FileText className="size-3 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span className="truncate">{label}</span>
            {page ? <span className="shrink-0">p. {page}</span> : null}
          </button>
        </TooltipTrigger>
        <TooltipContent>{tip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

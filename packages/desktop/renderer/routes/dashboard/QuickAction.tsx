import type { LucideIcon } from "lucide-react";

export interface QuickActionProps {
  icon: LucideIcon;
  title: string;
  description: string;
  onClick?: () => void;
  /** Ancre optionnelle pour la visite guidée (GuidedTour). */
  tourId?: string;
}

export function QuickAction({ icon: Icon, title, description, onClick, tourId }: QuickActionProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-tour-id={tourId}
      className="rounded-xl border border-border bg-card px-4 py-4 text-left transition-colors hover:bg-muted"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-foreground/[0.06] text-foreground">
          <Icon size={16} strokeWidth={1.5} />
        </span>
        <div className="min-w-0">
          <p className="text-[13.5px] font-medium text-foreground">{title}</p>
          <p className="mt-0.5 text-[12px] leading-tight text-muted-foreground">{description}</p>
        </div>
      </div>
    </button>
  );
}

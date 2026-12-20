import type { LucideIcon } from "lucide-react";

interface Chip {
  icon: LucideIcon;
  label: string;
}

export function ChipsRow({ chips }: { chips: readonly Chip[] }) {
  return (
    <div className="flex items-center gap-1.5 pt-2 flex-wrap">
      {chips.map((c, i) => {
        const Icon = c.icon;
        return (
          <button
            key={i}
            type="button"
            className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md border border-border bg-card text-[11.5px] text-foreground hover:bg-muted"
          >
            <Icon size={11} strokeWidth={1.5} />
            {c.label}
          </button>
        );
      })}
    </div>
  );
}

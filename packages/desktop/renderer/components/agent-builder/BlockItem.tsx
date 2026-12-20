import type { LucideIcon } from "lucide-react";

export interface BlockItemProps {
  icon: LucideIcon;
  name: string;
  subtitle: string;
}

export function BlockItem({ icon: Icon, name, subtitle }: BlockItemProps) {
  return (
    <button
      type="button"
      className="w-full px-2 py-1.5 flex items-center gap-2.5 rounded-md hover:bg-card hover:shadow-sm hover:border-border border border-transparent text-left"
    >
      <span className="size-7 rounded-md bg-card border border-border grid place-items-center text-muted-foreground shrink-0">
        <Icon size={13} strokeWidth={1.5} />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-[12px] font-medium text-foreground truncate">{name}</p>
        <p className="text-[10.5px] text-muted-foreground truncate">{subtitle}</p>
      </div>
    </button>
  );
}

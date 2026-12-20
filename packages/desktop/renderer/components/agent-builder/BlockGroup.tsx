import type { ReactNode } from "react";

interface BlockGroupProps {
  label: string;
  children: ReactNode;
}

export function BlockGroup({ label, children }: BlockGroupProps) {
  return (
    <div className="px-2 py-2">
      <div className="px-1.5 py-1 text-[10.5px] font-semibold tracking-wider uppercase text-muted-foreground">
        {label}
      </div>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

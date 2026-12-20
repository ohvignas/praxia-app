import type { ReactNode } from "react";

export function UserBubble({ children }: { children: ReactNode }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-xl border border-border bg-muted px-3 py-2 text-[13px] text-foreground leading-relaxed">
        {children}
      </div>
    </div>
  );
}

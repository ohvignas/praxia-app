import type { ReactNode } from "react";

export interface Section2Props {
  title: string;
  description?: string;
  right?: ReactNode;
  children: ReactNode;
}

export function Section2({ title, description, right, children }: Section2Props) {
  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground">{title}</h2>
          {description && (
            <p className="text-[12.5px] text-muted-foreground mt-0.5 max-w-[600px]">{description}</p>
          )}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

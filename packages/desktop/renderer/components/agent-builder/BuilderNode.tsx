import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export type NodeTone = "primary" | "emerald" | "blue" | "amber" | "zinc";

export interface BuilderNodeProps {
  x: number;
  y: number;
  w?: number;
  tone: NodeTone;
  icon: LucideIcon;
  title: string;
  subtitle: string;
  inputs: number;
  outputs: number;
  selected?: boolean;
  extra?: ReactNode;
}

const TONE_MAP: Record<NodeTone, string> = {
  primary: "bg-primary text-primary-foreground",
  emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  blue: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  zinc: "bg-muted text-foreground",
};

export function BuilderNode({
  x,
  y,
  w = 200,
  tone,
  icon: Icon,
  title,
  subtitle,
  inputs,
  outputs,
  selected,
  extra,
}: BuilderNodeProps) {
  return (
    <div
      className={
        "absolute rounded-xl bg-card border " +
        (selected
          ? "border-primary shadow-lg ring-4 ring-ring/30 dark:ring-ring/30"
          : "border-border shadow-sm")
      }
      style={{ left: x, top: y, width: w }}
    >
      <div className="px-3.5 py-3 flex items-start gap-2.5">
        <span
          className={
            "size-8 rounded-md grid place-items-center shrink-0 " +
            TONE_MAP[tone]
          }
        >
          <Icon size={15} strokeWidth={1.5} />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-[12.5px] font-semibold text-foreground leading-tight truncate">
            {title}
          </p>
          <p className="text-[10.5px] text-muted-foreground leading-tight mt-0.5 truncate">
            {subtitle}
          </p>
        </div>
      </div>
      {extra}
      {/* Input port — left edge */}
      {inputs > 0 && (
        <span
          className="absolute size-2.5 rounded-full bg-card border-2 border-muted-foreground/40"
          style={{ left: -5, top: 26 }}
        />
      )}
      {/* Output port — right edge */}
      {outputs > 0 && (
        <span
          className="absolute size-2.5 rounded-full bg-card border-2 border-muted-foreground/40"
          style={{ right: -5, top: 26 }}
        />
      )}
    </div>
  );
}

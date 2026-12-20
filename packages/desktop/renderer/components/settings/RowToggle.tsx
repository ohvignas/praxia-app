import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { Toggle } from "./Toggle";

export type RowToggleTone = "emerald" | "blue" | "zinc" | "amber" | "primary";

export interface RowToggleProps {
  icon: LucideIcon;
  tone: RowToggleTone;
  title: string;
  description: string;
  value: boolean;
  meta?: ReactNode;
  locked?: boolean;
  last?: boolean;
  /** When provided, makes the Toggle interactive and calls this on click. */
  onToggle?: () => void;
}

const TONE_MAP: Record<RowToggleTone, string> = {
  emerald: "bg-emerald-500/10 text-emerald-600",
  blue:    "bg-blue-500/10 text-blue-600",
  zinc:    "bg-muted text-muted-foreground",
  amber:   "bg-amber-500/10 text-amber-600",
  primary: "bg-primary text-primary-foreground",
};

export function RowToggle({
  icon: Icon,
  tone,
  title,
  description,
  value,
  meta,
  locked,
  last,
  onToggle,
}: RowToggleProps) {
  return (
    <div
      className={
        "px-5 py-4 flex items-center gap-4 " +
        (last ? "" : "border-b border-border")
      }
    >
      <span
        className={
          "size-9 rounded-md grid place-items-center shrink-0 " + TONE_MAP[tone]
        }
      >
        <Icon size={15} strokeWidth={1.5} />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-[13.5px] font-medium text-foreground flex items-center gap-2">
          {title}
          {locked && (
            <Lock size={11} strokeWidth={1.5} className="text-muted-foreground" aria-hidden="true" />
          )}
        </p>
        <p className="text-[12px] text-muted-foreground mt-0.5">{description}</p>
        {meta && <div className="mt-1.5">{meta}</div>}
      </div>
      <Toggle on={value} disabled={locked} onClick={onToggle} label={title} />
    </div>
  );
}

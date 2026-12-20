import { ArrowRight } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export type ConformityTone = "emerald" | "blue" | "amber" | "primary";

export interface ConformityCardProps {
  icon: LucideIcon;
  tone: ConformityTone;
  label: string;
  value: string;
  description: string;
  cta?: string;
}

const TONE_MAP: Record<ConformityTone, string> = {
  emerald: "bg-emerald-500/10 text-emerald-600",
  blue:    "bg-blue-500/10 text-blue-600",
  amber:   "bg-amber-500/10 text-amber-600",
  primary: "bg-primary text-primary-foreground",
};

export function ConformityCard({
  icon: Icon,
  tone,
  label,
  value,
  description,
  cta,
}: ConformityCardProps) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span
          className={
            "size-9 rounded-md grid place-items-center shrink-0 " + TONE_MAP[tone]
          }
        >
          <Icon size={15} strokeWidth={1.5} />
        </span>
        <div className="min-w-0">
          <p className="text-[11.5px] text-muted-foreground">{label}</p>
          <p className="text-[18px] font-semibold tabular-nums text-foreground leading-none mt-0.5">
            {value}
          </p>
        </div>
      </div>
      <p className="text-[12px] text-muted-foreground leading-snug">{description}</p>
      {cta && (
        <Button type="button" variant="outline" size="sm" className="mt-auto">
          {cta}
          <ArrowRight size={11} strokeWidth={1.5} />
        </Button>
      )}
    </div>
  );
}

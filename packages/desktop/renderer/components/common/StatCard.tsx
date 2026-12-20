import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

const TONES: Record<string, string> = {
  default: "bg-foreground/[0.06] text-foreground",
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  info: "bg-info/10 text-info",
  destructive: "bg-error/10 text-error",
};

export interface StatCardProps {
  icon: LucideIcon;
  label: string;
  value: string;
  detail?: string;
  accent?: keyof typeof TONES;
}

export function StatCard({ icon: Icon, label, value, detail, accent = "default" }: StatCardProps) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-border bg-card p-4">
      <div className={cn("rounded-xl p-2.5", TONES[accent])}>
        <Icon size={20} strokeWidth={1.5} />
      </div>
      <div className="min-w-0">
        <p className="text-[11.5px] text-muted-foreground">{label}</p>
        <p className="mt-0.5 text-[22px] font-semibold leading-none tabular-nums text-foreground">{value}</p>
        {detail && <p className="mt-1 text-[11.5px] text-muted-foreground">{detail}</p>}
      </div>
    </div>
  );
}

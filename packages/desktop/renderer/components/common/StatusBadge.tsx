import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

// Texte en text-foreground sur fond teinté : les tokens success/warning/error/info
// sont trop clairs en thème clair pour porter du texte (contraste < 4,5:1). La teinte
// reste portée par la bordure, le fond et l'icône ; le libellé double toujours la couleur.
const TONE_MAP: Record<string, string> = {
  success: "border-success/40 bg-success/10 text-foreground",
  warning: "border-warning/40 bg-warning/10 text-foreground",
  error: "border-error/40 bg-error/10 text-foreground",
  info: "border-info/40 bg-info/10 text-foreground",
  muted: "border-border bg-muted text-muted-foreground",
};

const ICON_TONE_MAP: Record<string, string> = {
  success: "text-success",
  warning: "text-warning",
  error: "text-error",
  info: "text-info",
};

export interface StatusBadgeProps {
  tone: keyof typeof TONE_MAP;
  icon?: LucideIcon;
  children: ReactNode;
}

export function StatusBadge({ tone, icon: Icon, children }: StatusBadgeProps) {
  return (
    <span
      className={
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium " +
        (TONE_MAP[tone] ?? TONE_MAP.muted)
      }
    >
      {Icon && <Icon size={12} strokeWidth={1.5} className={ICON_TONE_MAP[tone]} />}
      {children}
    </span>
  );
}

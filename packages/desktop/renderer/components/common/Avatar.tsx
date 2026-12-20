export type AvatarTone = "default" | "primary" | "blue" | "emerald" | "amber" | "rose" | "zinc";

// Initiales en text-foreground sur fond teinté par un token sémantique : la teinte distingue
// les clients, le texte reste lisible (≥ 4,5:1) en clair comme en sombre (UX-6). Pas de
// palette brute : « text-amber-700 » tombait à ~2:1 sur le fond sombre.
const TONE_MAP: Record<AvatarTone, string> = {
  default: "bg-muted text-foreground",
  primary: "bg-primary/10 text-foreground",
  blue: "bg-info/20 text-foreground",
  emerald: "bg-success/20 text-foreground",
  amber: "bg-warning/20 text-foreground",
  rose: "bg-error/20 text-foreground",
  zinc: "bg-foreground/[0.06] text-muted-foreground",
};

export interface AvatarProps {
  initials: string;
  tone?: AvatarTone;
}

export function Avatar({ initials, tone = "default" }: AvatarProps) {
  return (
    <span
      className={
        "inline-flex items-center justify-center size-9 rounded-full text-[12px] font-semibold " +
        TONE_MAP[tone]
      }
    >
      {initials}
    </span>
  );
}

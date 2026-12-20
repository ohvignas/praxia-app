import { Archive } from "lucide-react";
import { formatDateFr } from "@/lib/format-date-fr";

export interface ClosedCaseBannerProps {
  closedAt: string;
  reason: string | null;
  retainUntil: string | null;
}

/** Bandeau de la vue d'ensemble d'une affaire clôturée. */
export function ClosedCaseBanner({ closedAt, reason, retainUntil }: ClosedCaseBannerProps) {
  const parts = [
    `Clôturée le ${formatDateFr(closedAt)}`,
    ...(reason ? [`Motif : ${reason}`] : []),
    ...(retainUntil ? [`Conservation jusqu'au ${formatDateFr(retainUntil)}`] : []),
  ];
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-4 py-2.5 text-[12.5px] text-foreground"
    >
      <Archive size={14} strokeWidth={1.5} className="shrink-0 text-muted-foreground" aria-hidden="true" />
      <span>{parts.join(" · ")}</span>
    </div>
  );
}

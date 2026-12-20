import { BookOpen, Loader2 } from "lucide-react";
import { formatEta, type PackDownloadState } from "@/hooks/useDownloadProgress";
import { PACK_PHASE_LABEL } from "@/components/layout/DownloadIndicator";
import { formatBytes, formatPercent } from "../../../electron/format-units";

/** Phases « install » (post-téléchargement) : on parle d'installation, pas de download. */
const INSTALL_PHASES = new Set(["decompress", "index", "install"]);

function titleFor(phase: string, jurisdictionLabel: string): string {
  return INSTALL_PHASES.has(phase)
    ? `Installation de la bibliothèque juridique ${jurisdictionLabel}`
    : `Téléchargement de la bibliothèque juridique ${jurisdictionLabel}`;
}

/** « 90 % · ~2 min restant » — pourcentage + ETA si calculable. */
function percentEta(pack: PackDownloadState): string {
  const eta = pack.etaSec !== undefined ? ` · ${formatEta(pack.etaSec)} restant` : "";
  return `${formatPercent(pack.percent)}${eta}`;
}

/** « Téléchargement · 1,4 / 3,6 Go » — phase lisible + octets si fournis. */
function detail(pack: PackDownloadState): string {
  const phase = PACK_PHASE_LABEL[pack.phase] ?? pack.phase;
  if (pack.bytesDownloaded !== undefined && pack.totalBytes !== undefined && pack.totalBytes > 0) {
    return `${phase} · ${formatBytes(pack.bytesDownloaded)} / ${formatBytes(pack.totalBytes)}`;
  }
  return phase;
}

/**
 * Indicateur partagé de progression du pack juridique (barre + nom + phase + ETA
 * + octets). Affiché DANS les vues (catalogue, réglages) — pas seulement la
 * pastille du header — pour que l'utilisateur voie le téléchargement sans le
 * chercher. `variant="card"` : encart plein (état « aucun pack »). `variant="banner"` :
 * bandeau compact (un pack est déjà installé, un palier se télécharge encore).
 */
export function LegalPackProgressCard({
  pack,
  variant = "card",
  jurisdictionLabel = "France",
}: {
  pack: PackDownloadState;
  variant?: "card" | "banner";
  jurisdictionLabel?: string;
}) {
  const pct = Math.min(100, Math.max(2, pack.percent));

  if (variant === "banner") {
    return (
      <div className="border-b border-border bg-muted/40 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <Loader2 size={14} strokeWidth={1.5} className="shrink-0 animate-spin text-muted-foreground" />
          <span className="text-[13px] font-medium text-foreground">
            {titleFor(pack.phase, jurisdictionLabel)}
          </span>
          <span className="ml-auto text-[13px] tabular-nums text-muted-foreground">
            {percentEta(pack)}
          </span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border p-6">
      <div className="flex items-center gap-2.5">
        <BookOpen size={18} strokeWidth={1.5} className="text-muted-foreground" />
        <h2 className="flex-1 text-[15px] font-semibold text-foreground">
          {titleFor(pack.phase, jurisdictionLabel)}
        </h2>
        <span className="text-[13px] tabular-nums text-muted-foreground">{percentEta(pack)}</span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-3 text-[13px] text-muted-foreground">
        {detail(pack)} · pack officiel : codes, jurisprudence, conventions collectives.
        L&apos;installation continue en arrière-plan, vous pouvez utiliser Praxia pendant ce temps.
      </p>
    </div>
  );
}

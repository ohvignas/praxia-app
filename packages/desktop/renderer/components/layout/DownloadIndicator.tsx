import { Check, Cpu, Download, Scale, TriangleAlert, X } from "lucide-react";
import { HeaderPopover } from "./HeaderPopover";
import { formatEta, useDownloadProgress } from "../../hooks/useDownloadProgress";
import { formatBytes, formatPercent } from "../../../electron/format-units";

export const PACK_PHASE_LABEL: Record<string, string> = {
  download: "Téléchargement",
  decompress: "Décompression",
  index: "Préparation de la recherche",
  install: "Installation",
  done: "Terminé",
};

function ProgressRow({
  icon,
  title,
  subtitle,
  percent,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  percent: number;
}) {
  return (
    <div className="px-3.5 py-3">
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground">{icon}</span>
        <span className="flex-1 truncate text-[12.5px] font-medium text-foreground">{title}</span>
        <span className="text-[12px] tabular-nums text-muted-foreground">{formatPercent(percent)}</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-all"
          style={{ width: `${Math.min(100, Math.max(2, percent))}%` }}
        />
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">{subtitle}</p>
    </div>
  );
}

/**
 * Indicateur de téléchargements (TopBar). Pastille compacte « ↓ Modèle 33 % ·
 * Bibliothèque 42 % » ; au clic, un popover détaille chaque tâche (nom, barre,
 * temps restant estimé). À la complétion du pack, badge « prête ✓ » 5 s.
 * Bridge absent (dev navigateur) → ne rend rien.
 */
export function DownloadIndicator() {
  const { model, pack, packReady, packError, dismissPackError, active } = useDownloadProgress();

  if (!active && !packReady && packError === null) return null;

  const parts: string[] = [];
  // Version réelle du manifeste toujours visible pendant l'installation.
  if (pack !== null) parts.push(`Bibliothèque${pack.version ? ` v${pack.version}` : ""} ${formatPercent(pack.percent)}`);
  // On ne montre PAS le nom technique du modèle (qwen / bge-m3…) : pour l'avocat c'est
  // « l'IA en local ». Progression agrégée et stable (cf. aggregateInflightModels).
  if (model !== null) parts.push(`IA locale ${formatPercent(model.percent)}`);

  return (
    <div className="flex items-center gap-2">
      {active && (
        <HeaderPopover
          label="Téléchargements en cours"
          triggerClassName="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-muted px-2.5 text-[12px] tabular-nums text-muted-foreground hover:bg-muted/70"
          trigger={() => (
            <>
              <Download size={13} strokeWidth={1.5} />
              <span>{parts.join(" · ")}</span>
            </>
          )}
        >
          <div className="divide-y divide-border">
            {model !== null && (
              <ProgressRow
                icon={<Cpu size={14} strokeWidth={1.5} />}
                title="Installation de l'IA en local"
                subtitle={
                  model.etaSec !== undefined
                    ? `Moteur d'intelligence artificielle · ${formatEta(model.etaSec)} restant`
                    : "Moteur d'intelligence artificielle, sur votre Mac…"
                }
                percent={model.percent}
              />
            )}
            {pack !== null && (
              <ProgressRow
                icon={<Scale size={14} strokeWidth={1.5} />}
                title={`Bibliothèque juridique France${pack.version ? ` · v${pack.version}` : ""}`}
                subtitle={
                  pack.bytesDownloaded !== undefined && pack.totalBytes !== undefined
                    ? `${PACK_PHASE_LABEL[pack.phase] ?? pack.phase} · ${formatBytes(pack.bytesDownloaded)} / ${formatBytes(pack.totalBytes)}${pack.etaSec !== undefined ? ` · ${formatEta(pack.etaSec)} restant` : ""}`
                    : `${PACK_PHASE_LABEL[pack.phase] ?? pack.phase} · bibliothèque officielle`
                }
                percent={pack.percent}
              />
            )}
            <p className="px-3.5 py-2.5 text-[11px] text-muted-foreground">
              Les téléchargements continuent en arrière-plan. Vous pouvez utiliser Praxia pendant ce temps.
            </p>
          </div>
        </HeaderPopover>
      )}
      {packReady && (
        <span
          role="status"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 text-[12px] text-emerald-700 dark:text-emerald-400"
        >
          <Check size={13} strokeWidth={1.5} />
          <span>Bibliothèque juridique prête ✓</span>
        </span>
      )}
      {packError !== null && (
        <span
          role="alert"
          className="inline-flex h-8 max-w-md items-center gap-1.5 rounded-md border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-2.5 text-[12px] text-red-700 dark:text-red-400"
        >
          <TriangleAlert size={13} strokeWidth={1.5} className="shrink-0" />
          <span className="truncate" title={packError}>
            {packError}
          </span>
          <button
            type="button"
            aria-label="Fermer l'erreur"
            onClick={dismissPackError}
            className="shrink-0 rounded p-0.5 hover:bg-red-100 dark:hover:bg-red-900/40"
          >
            <X size={12} strokeWidth={1.5} />
          </button>
        </span>
      )}
    </div>
  );
}

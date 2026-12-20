import { Library, Scale, BookOpen, Landmark } from "lucide-react";
import { useLibraryStats } from "@/hooks/useLibraryStats";

const KIND_LABELS: Record<string, { label: string; icon: typeof Scale }> = {
  statute: { label: "Codes & lois", icon: BookOpen },
  case_law: { label: "Décisions de justice", icon: Scale },
  regulation: { label: "Règlements", icon: Landmark },
};

const fmt = new Intl.NumberFormat("fr-FR");

/**
 * En-tête de la bibliothèque : titre éditorial + chiffres-clés du pack
 * (documents par famille de sources). Dégrade en titre seul si le sidecar de
 * stats n'est pas encore calculé (404 stats_pending).
 */
export function LibraryStatsHeader({ jurisdictionId }: { jurisdictionId: string }) {
  const { stats } = useLibraryStats(jurisdictionId);
  return (
    <div className="px-6 pt-8 pb-2">
      <div className="flex items-center gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted">
          <Library size={20} strokeWidth={1.5} className="text-foreground" />
        </div>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Bibliothèque juridique France
          </h1>
          <p className="text-[13px] text-muted-foreground">
            {stats
              ? `${fmt.format(stats.totalDocuments)} documents officiels · v${stats.packVersion}`
              : "Codes, jurisprudence et règlements officiels, disponibles et prêts pour la recherche sur ce Mac."}
          </p>
        </div>
      </div>
      {stats && (
        <div className="mt-4 grid grid-cols-3 gap-3">
          {Object.entries(KIND_LABELS).map(([kind, meta]) => {
            const count = stats.bySourceKind[kind];
            if (count === undefined) return null;
            const Icon = meta.icon;
            return (
              <div
                key={kind}
                data-testid="library-stat-card"
                className="rounded-lg border border-border bg-card px-4 py-3"
              >
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Icon size={14} strokeWidth={1.5} />
                  <span className="text-[11.5px] font-medium uppercase tracking-wide">{meta.label}</span>
                </div>
                <div className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                  {fmt.format(count)}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

import { BookOpen, Scale, Landmark, FileText, ArrowRight } from "lucide-react";
import { useLibraryStats } from "@/hooks/useLibraryStats";
import { useRecents } from "@/hooks/useRecents";

const fmt = new Intl.NumberFormat("fr-FR");

/**
 * Accueil du volet lecteur de l'onglet Parcourir (remplace la phrase vide
 * « Sélectionnez un article… ») : chiffres du pack, derniers articles consultés
 * (ré-ouvrables en un clic) et conseil de navigation.
 */
export function LibraryBrowseWelcome({
  jurisdictionId,
  onOpenArticle,
}: {
  jurisdictionId: string;
  onOpenArticle: (documentId: string) => void;
}) {
  const { stats } = useLibraryStats(jurisdictionId);
  const { articles } = useRecents();
  const rows = stats
    ? ([
        ["statute", "Codes & lois", BookOpen],
        ["case_law", "Décisions de justice", Scale],
        ["regulation", "Règlements", Landmark],
      ] as const)
    : [];
  return (
    <div className="mx-auto w-full max-w-[560px] px-8 py-12">
      <h2 className="text-[15px] font-semibold text-foreground">
        Explorer le corpus officiel
      </h2>
      <p className="mt-1 text-[13px] text-muted-foreground">
        Dépliez le sommaire à gauche pour naviguer par source — codes, jurisprudence,
        conventions — jusqu'à l'article, puis lisez-le ici.
      </p>
      {stats && (
        <div className="mt-5 space-y-2">
          {rows.map(([kind, label, Icon]) => {
            const count = stats.bySourceKind[kind];
            if (count === undefined) return null;
            return (
              <div key={kind} className="flex items-center gap-2.5 text-[13px]">
                <Icon size={15} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
                <span className="text-muted-foreground">{label}</span>
                <span className="ml-auto tabular-nums font-medium text-foreground">
                  {fmt.format(count)}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {articles.length > 0 && (
        <div className="mt-7">
          <h3 className="text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground">
            Derniers articles consultés
          </h3>
          <div className="mt-2 space-y-1.5">
            {articles.slice(0, 4).map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => onOpenArticle(a.id)}
                className="flex w-full items-center gap-2 rounded-md border border-border px-3 py-2 text-left text-[13px] hover:bg-muted"
              >
                <FileText size={14} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
                <span className="truncate text-foreground">{a.title}</span>
                <ArrowRight size={13} strokeWidth={1.5} className="ml-auto shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

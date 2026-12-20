import { makeAssistantToolUI } from "@assistant-ui/react";

type Args = { query: string; limit?: number };
type PieceHit = { sourceLabel: string; pageRange: string | null };
type DossierHit = {
  id: string;
  title: string;
  clientName?: string;
  snippet?: string;
  pieces?: PieceHit[];
};
type Result = { count: number; results: DossierHit[] };

/**
 * Carte de résultats (exportée pour les tests) : chaque pièce trouvée affiche
 * « sourceLabel · p. pageRange » — la citation reste vérifiable par l'avocat.
 */
export function SearchDossiersResultCard({ result }: { result: Result }) {
  return (
    <div className="my-1 rounded-lg border border-border bg-card p-3">
      <p className="mb-2 text-xs text-muted-foreground">{result.count} affaire(s)</p>
      <ul className="space-y-1">
        {result.results.map((r) => (
          <li key={r.id} className="text-sm">
            <span className="font-medium text-foreground">{r.title}</span>
            {r.clientName ? <span className="text-muted-foreground"> · {r.clientName}</span> : null}
            {r.snippet ? <span className="text-muted-foreground"> · {r.snippet}</span> : null}
            {r.pieces && r.pieces.length > 0 ? (
              <ul className="mt-0.5 space-y-0.5 pl-4">
                {r.pieces.map((p, i) => (
                  <li key={`${r.id}-piece-${i}`} className="text-xs text-muted-foreground">
                    <span className="text-foreground">{p.sourceLabel}</span>
                    {p.pageRange ? <span> · p. {p.pageRange}</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export const SearchDossiersToolUI = makeAssistantToolUI<Args, Result>({
  toolName: "chercher_dossier",
  render: ({ args, result, status }) => {
    if (status.type === "running" || !result) {
      return (
        <div className="my-1 flex items-center gap-2 rounded-md border border-border bg-card/50 px-3 py-1.5 text-xs text-muted-foreground">
          <span className="size-1.5 animate-pulse rounded-full bg-muted-foreground/60" />
          Recherche d'affaires{args?.query ? ` « ${args.query} »` : ""}…
        </div>
      );
    }
    return <SearchDossiersResultCard result={result} />;
  },
});

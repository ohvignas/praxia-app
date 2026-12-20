import { makeAssistantToolUI } from "@assistant-ui/react";
import { Scale } from "lucide-react";
import { OfficialArticleButton } from "@/components/citations/OpenArticleButton";

type Args = { query: string; limit?: number };
type LegalHit = {
  citation: string;
  title: string;
  snippet: string;
  url?: string;
};
/** Requête refusée par le serveur (trop longue) : rien n'a été envoyé, l'assistant reformule. */
type Refusal = { error: string; message?: string };
type Result = { count: number; results: LegalHit[] } | Refusal;

/**
 * Carte des SOURCES juridiques retrouvées par `chercher_bibliotheque_juridique`
 * (exportée pour les tests). Rendue sous la réponse pour que l'avocat voie
 * EXACTEMENT sur quoi l'assistant s'est fondé — chaque source affiche sa
 * référence officielle (citation) + un extrait, condition de confiance d'un
 * outil juridique.
 */
export function SearchLegalLibraryResultCard({ result }: { result: Result }) {
  if (!("results" in result) || !Array.isArray(result.results)) {
    return (
      <p className="my-1 text-xs text-muted-foreground">
        {"error" in result && result.error === "requete_vide" ? "Requête vide" : "Requête trop longue"} : l&apos;assistant
        reformule en termes de recherche.
      </p>
    );
  }
  if (result.count === 0) {
    return (
      <p className="my-1 text-xs text-muted-foreground">
        Aucune source trouvée dans la bibliothèque juridique pour cette recherche.
      </p>
    );
  }
  // Dropdown REPLIÉ par défaut : la liste des sources ne doit pas noyer le chat,
  // mais reste consultable d'un clic (« quelles sources Praxia a-t-il utilisées ? »).
  return (
    <details className="my-1 rounded-lg border border-border bg-card/60 text-xs">
      <summary className="flex cursor-pointer select-none items-center gap-1.5 px-3 py-2 font-medium text-muted-foreground hover:text-foreground">
        <Scale size={12} strokeWidth={1.5} />
        {result.count} source{result.count > 1 ? "s" : ""} juridique{result.count > 1 ? "s" : ""}
      </summary>
      <ol className="space-y-2 px-3 pb-3 pt-1">
        {result.results.map((r, i) => (
          <li key={`${r.citation}-${i}`} className="border-l-2 border-border pl-2.5">
            <p className="text-[13px] font-medium text-foreground">{r.title}</p>
            <p className="text-[11.5px] font-medium text-muted-foreground">
              {r.citation}
              <OfficialArticleButton citation={r.citation} />
            </p>
            {r.snippet ? (
              <p className="mt-0.5 line-clamp-3 text-[11.5px] leading-snug text-muted-foreground">
                {r.snippet}
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

export const SearchLegalLibraryToolUI = makeAssistantToolUI<Args, Result>({
  toolName: "chercher_bibliotheque_juridique",
  render: ({ args, result, status }) => {
    if (status.type === "running" || !result) {
      return (
        <div className="my-1 flex items-center gap-2 rounded-md border border-border bg-card/50 px-3 py-1.5 text-xs text-muted-foreground">
          <span className="size-1.5 animate-pulse rounded-full bg-muted-foreground/60" />
          Recherche dans la bibliothèque juridique{args?.query ? ` « ${args.query} »` : ""}…
        </div>
      );
    }
    return <SearchLegalLibraryResultCard result={result} />;
  },
});

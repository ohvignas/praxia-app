import { makeAssistantToolUI } from "@assistant-ui/react";
import { Telescope, FileText, Scale } from "lucide-react";

type Args = { question: string };
type Source = {
  n: number;
  type: "document" | "legal";
  label: string;
  page?: string;
  url?: string;
  snippet: string;
  score: number;
};
type Result = { ok: false; message: string } | { ok: true; sources: Source[] };

/**
 * UI générative de l'outil `recherche_approfondie` (boucle LOCALE, sans Internet).
 * — running : « Recherche approfondie… » (Telescope + pulse).
 * — résultat ok:false : ligne muette honnête (ex. aucun dossier ouvert).
 * — résultat avec sources : liste, pièces (FileText) vs juridique (Scale).
 */
export const DeepResearchToolUI = makeAssistantToolUI<Args, Result>({
  toolName: "recherche_approfondie",
  render: ({ result, status }) => {
    if (status.type === "running" || !result) {
      return (
        <div className="my-1 flex items-center gap-2 rounded-md border border-border bg-card/50 px-3 py-1.5 text-xs text-muted-foreground">
          <Telescope className="size-3.5 animate-pulse" strokeWidth={1.5} />
          Recherche approfondie…
        </div>
      );
    }

    if (!result.ok) {
      return (
        <div className="my-1 flex items-center gap-2 rounded-md border border-border bg-card/50 px-3 py-1.5 text-xs text-muted-foreground">
          <Telescope className="size-3.5" strokeWidth={1.5} />
          {result.message}
        </div>
      );
    }

    return (
      <div className="my-1 rounded-lg border border-border bg-card p-3">
        <div className="mb-2 flex items-center gap-2">
          <Telescope className="size-3.5 text-muted-foreground" strokeWidth={1.5} />
          <p className="text-xs text-muted-foreground">
            {result.sources.length} source(s) locale(s)
          </p>
        </div>
        <ul className="space-y-1.5">
          {result.sources.map((s) => (
            <li key={s.n} className="flex gap-2 text-sm">
              {s.type === "legal" ? (
                <Scale className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.5} />
              ) : (
                <FileText className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.5} />
              )}
              <span>
                <span className="font-medium text-foreground">
                  {s.label}
                  {s.page ? <span className="text-muted-foreground"> · {s.page}</span> : null}
                </span>
                {s.snippet ? (
                  <span className="block text-xs text-muted-foreground">{s.snippet}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  },
});

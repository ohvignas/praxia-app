import { makeAssistantToolUI } from "@assistant-ui/react";
import { LienExterne } from "@/components/liens/LienExterne";
import { Globe } from "lucide-react";

type Args = { query: string };
type Hit = { title: string; url: string; snippet: string; citation?: string };
type Engine = "DuckDuckGo" | "Perplexity";
type Result =
  | { configured: false; engine: Engine; message: string }
  | { configured: true; engine: Engine; sanitizedQuery: string; piiRemoved: number; hits: Hit[] };

/**
 * UI générative de l'outil `rechercher_web`.
 * — running : « Recherche web… » (Globe + pulse).
 * — résultat non configuré : ligne muette honnête (message du moteur).
 * — résultat avec hits : liens externes + badge « via {moteur} » + « Éléments masqués : N » (masquage par
 *   motifs seulement : les noms ne sont pas détectés, un 0 ne veut pas dire « requête sans donnée »).
 */
export const WebSearchToolUI = makeAssistantToolUI<Args, Result>({
  toolName: "rechercher_web",
  render: ({ args, result, status }) => {
    if (status.type === "running" || !result) {
      return (
        <div className="my-1 flex items-center gap-2 rounded-md border border-border bg-card/50 px-3 py-1.5 text-xs text-muted-foreground">
          <Globe className="size-3.5 animate-pulse" strokeWidth={1.5} />
          Recherche web{args?.query ? ` « ${args.query} »` : ""}…
        </div>
      );
    }

    if (!result.configured) {
      return (
        <div className="my-1 flex items-center gap-2 rounded-md border border-border bg-card/50 px-3 py-1.5 text-xs text-muted-foreground">
          <Globe className="size-3.5" strokeWidth={1.5} />
          {result.message}
        </div>
      );
    }

    return (
      <div className="my-1 rounded-lg border border-border bg-card p-3">
        <div className="mb-2 flex items-center gap-2">
          <Globe className="size-3.5 text-muted-foreground" strokeWidth={1.5} />
          <p className="text-xs text-muted-foreground">{result.hits.length} source(s)</p>
          <span className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
            via {result.engine}
          </span>
          <span className="ml-auto rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
            Éléments masqués : {result.piiRemoved} (e-mails, téléphones, numéros)
          </span>
        </div>
        <ul className="space-y-1.5">
          {result.hits.map((h, i) => (
            <li key={`${h.url}-${i}`} className="text-sm">
              <LienExterne
                href={h.url}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-foreground underline-offset-2 hover:underline"
              >
                {h.title}
              </LienExterne>
              {h.snippet ? <span className="block text-xs text-muted-foreground">{h.snippet}</span> : null}
            </li>
          ))}
        </ul>
      </div>
    );
  },
});

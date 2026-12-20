import { useState } from "react";
import { Gavel } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/client";
import { estPhraseLisible } from "@/lib/api/user-message";
import { getCitingDecisions, type CitingDecisionDto } from "@/lib/api/legal-library";

export interface CitingDecisionsProps {
  jurisdictionId: string;
  documentId: string;
  onOpen: (decision: { id: string; title: string; citation: string }) => void;
}

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "done"; data: CitingDecisionDto[]; truncated: boolean };

/**
 * « Décisions qui citent cet article » (bibliothèque en ligne) : chargé à la demande. Un serveur plus ancien ou une base
 * sans index renvoie un message (« pas encore disponible ») qui s'affiche tel quel, jamais une liste vide trompeuse.
 */
export function CitingDecisions({ jurisdictionId, documentId, onOpen }: CitingDecisionsProps) {
  const [state, setState] = useState<State>({ kind: "idle" });

  const load = (): void => {
    setState({ kind: "loading" });
    getCitingDecisions(jurisdictionId, documentId)
      .then((r) => setState({ kind: "done", data: r.data, truncated: r.truncated }))
      .catch((err: unknown) =>
        setState({
          kind: "error",
          message:
            err instanceof ApiError && estPhraseLisible(err.serverMessage)
              ? err.serverMessage.trim()
              : "La liste des décisions n'a pas pu être chargée. Réessayez dans quelques instants.",
        }),
      );
  };

  return (
    <div className="flex flex-col gap-2">
      {(state.kind === "idle" || state.kind === "error") && (
        <div>
          <Button type="button" variant="outline" size="sm" onClick={load}>
            <Gavel size={14} strokeWidth={1.5} className="mr-1.5" />
            Décisions qui citent cet article
          </Button>
        </div>
      )}
      {state.kind === "loading" && <p className="text-[12.5px] text-muted-foreground">Chargement des décisions…</p>}
      {state.kind === "error" && (
        <p role="alert" className="text-[12.5px] text-foreground">
          {state.message}
        </p>
      )}
      {state.kind === "done" && (
        <section aria-label="Décisions qui citent cet article" className="flex flex-col gap-1">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
            Décisions qui citent cet article
          </div>
          {state.data.length === 0 ? (
            <p className="text-[12.5px] text-muted-foreground">
              {state.truncated
                ? "Aucune décision parmi les premières citations lues : d'autres décisions peuvent citer cet article."
                : "Aucune décision de la bibliothèque en ligne ne cite cet article."}
            </p>
          ) : (
            <ul className="flex flex-col">
              {state.data.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => onOpen({ id: d.id, title: d.citation, citation: d.citation })}
                    className="block w-full rounded-md px-2 py-1.5 text-left text-[12.5px] text-foreground hover:bg-muted"
                  >
                    {d.citation}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {state.truncated && state.data.length > 0 && (
            <p className="text-[11.5px] text-muted-foreground">
              Liste limitée aux premières décisions trouvées : d'autres décisions peuvent citer cet article.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

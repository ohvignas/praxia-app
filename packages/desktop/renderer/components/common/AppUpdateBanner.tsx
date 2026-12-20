import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Download, RefreshCw } from "lucide-react";
import type { AppUpdateState } from "../../praxia-bridge.d";
import { formatPercent } from "../../../electron/format-units";

export function AppUpdateBanner() {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const navigate = useNavigate();
  const [state, setState] = useState<AppUpdateState | null>(null);

  useEffect(() => {
    if (!bridge?.onAppUpdateState) return;
    return bridge.onAppUpdateState((s) => setState(s));
  }, [bridge]);

  if (state?.status === "downloading") {
    return (
      <div className="flex items-center gap-2 border-b border-border bg-muted px-4 py-1.5 text-xs text-foreground">
        <Download size={13} strokeWidth={1.5} />
        <span>Téléchargement de la mise à jour… {formatPercent(state.percent ?? 0)}</span>
      </div>
    );
  }
  if (state?.status === "downloaded") {
    const visibleNotes = state.notes?.slice(0, 5);
    return (
      <div className="flex flex-col border-b border-border bg-muted text-xs text-foreground">
        <div className="flex items-center gap-3 px-4 py-1.5">
          <RefreshCw size={13} strokeWidth={1.5} />
          <span>
            Nouvelle version {state.version ? `v${state.version} ` : ""}prête.
          </span>
          {!visibleNotes?.length && (
            <button
              type="button"
              onClick={() => navigate("/settings/release-notes")}
              className="ml-auto rounded-md px-2 py-0.5 font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Voir les nouveautés
            </button>
          )}
          <button
            type="button"
            onClick={() => void bridge?.installAppUpdate?.()}
            className="rounded-md border border-border bg-card px-2 py-0.5 font-medium hover:bg-background"
          >
            Redémarrer pour installer
          </button>
        </div>
        {visibleNotes?.length ? (
          <ul className="flex flex-col gap-0.5 px-4 pb-1.5 text-muted-foreground">
            {visibleNotes.map((note) => (
              <li key={note} className="flex items-start gap-1.5">
                <span className="mt-px shrink-0 select-none">·</span>
                <span>{note}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }
  return null; // none / checking / available(en fond) / error → rien
}

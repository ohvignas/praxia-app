import { AlertCircle, CheckCircle2, Loader2, X } from "lucide-react";
import { relativeTime } from "@/lib/agents/format";
import { summarizeOutput } from "@/lib/agents/summarize";

export interface RunStepRow {
  id: string;
  run_id: string;
  node_id: string;
  node_label: string;
  status: string;
  output: string | null;
  error: string | null;
  ordinal: number;
}

export interface RunRow {
  id: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  error: string | null;
  steps: RunStepRow[];
}

function parseOutput(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function truncate(text: string, max = 180): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function formatOutput(raw: string | null): string {
  return truncate(summarizeOutput(parseOutput(raw)).replace(/^\u2705\ufe0f?\s*/, ""));
}

function runStatus(run: RunRow) {
  if (run.status === "error") return { label: "Échec", className: "text-destructive", Icon: AlertCircle };
  if (run.status === "success") return { label: "Réussi", className: "text-emerald-600 dark:text-emerald-400", Icon: CheckCircle2 };
  return { label: "En cours", className: "text-muted-foreground", Icon: Loader2 };
}

function stepStatusLabel(status: string): string {
  if (status === "done") return "Terminé";
  if (status === "error") return "Erreur";
  if (status === "running") return "En cours";
  return status;
}

export function RunHistoryPanel({ runs, premium = false, onClose }: { runs: RunRow[]; premium?: boolean; onClose: () => void }) {
  return (
    <div className="absolute right-4 top-4 z-20 w-[360px] max-h-[80%] overflow-auto rounded-lg border border-border bg-card shadow-lg">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-border">
        <span className="text-[13px] font-medium text-foreground">Historique des exécutions</span>
        <button type="button" aria-label="Fermer" onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={14} strokeWidth={1.5} /></button>
      </div>
      <ul className="p-3 space-y-3">
        {runs.length === 0 && <li className="text-[12.5px] text-muted-foreground">Aucune exécution.</li>}
        {runs.map((r) => {
          const status = runStatus(r);
          return (
            <li key={r.id} className="rounded-md border border-border p-2.5 text-[12.5px]">
              <div className="flex items-center justify-between gap-3">
                <span className={`inline-flex items-center gap-1.5 ${status.className}`}>
                  <status.Icon size={13} strokeWidth={1.5} className={r.status === "running" ? "animate-spin" : undefined} />
                  {status.label}
                </span>
                <span className="shrink-0 text-muted-foreground">{relativeTime(r.started_at)}</span>
              </div>
              {r.error && <p className="mt-1 break-words text-[11.5px] text-destructive">{r.error}</p>}
              {!premium && r.steps.length > 0 && (
                <p className="mt-2 rounded-md bg-muted px-2 py-1.5 text-[11.5px] text-muted-foreground">
                  Détails des modules inclus avec Premium.
                </p>
              )}
              {premium && r.steps.length > 0 && (
                <ol className="mt-2 space-y-2 border-t border-border pt-2">
                  {r.steps.map((s) => (
                    <li key={s.id} className="text-[11.5px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate font-medium text-foreground">{s.node_label}</span>
                        <span className={s.status === "error" ? "shrink-0 text-destructive" : "shrink-0 text-muted-foreground"}>
                          {stepStatusLabel(s.status)}
                        </span>
                      </div>
                      {s.error ? (
                        <p className="mt-0.5 break-words text-destructive">{truncate(s.error)}</p>
                      ) : (
                        <p className="mt-0.5 break-words text-muted-foreground">{formatOutput(s.output)}</p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

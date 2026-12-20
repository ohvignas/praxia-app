/**
 * CalendarCard — real CRUD deadlines (calendrier procédural).
 * Data source: GET/POST /v1/cases/:id/deadlines, PATCH/DELETE ./:deadlineId
 * Sorted by due_date ascending. « dans n jours » pour les échéances à venir, « En retard de n jours »
 * pour un délai dépassé non fait ; suppression après confirmation ; échec d'ajout annoncé.
 */
import { useState, type KeyboardEvent } from "react";
import { Trash2, Plus, CalendarClock, AlertCircle, AlertTriangle, Loader2, FileSearch } from "lucide-react";
import { Panel, PanelHeader } from "@/components/common/Panel";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { DeadlineSuggestions } from "@/components/cases/DeadlineSuggestions";
import type { UseCaseDeadlinesResult } from "@/hooks/useCaseDeadlines";
import { DEADLINE_KINDS, DEADLINE_KIND_LABELS, type DeadlineKind } from "@/lib/deadline-kinds";
import { overdueLabel, parseLocalDay, relativeDayLabel } from "@/lib/dates/local-day";
import { useAiModelSettings } from "@/hooks/useAiModelSettings";
import { DEADLINE_SUGGEST_ONLINE_NOTE } from "@/lib/ai-model-copy";
import { messageUtilisateur } from "@/lib/api/user-message";

interface CalendarCardProps {
  deadlines: UseCaseDeadlinesResult;
  /** Affaire dont on lit les pièces pour proposer des échéances ; absent → pas de proposition. */
  caseId?: string | undefined;
}

function formatDate(isoDate: string): string {
  return parseLocalDay(isoDate).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function CalendarCard({ deadlines, caseId }: CalendarCardProps) {
  const { deadlines: list, loading, error, add, update, remove } = deadlines;
  const [draftLabel, setDraftLabel] = useState("");
  const [draftDate, setDraftDate] = useState("");
  const [draftKind, setDraftKind] = useState<DeadlineKind>("echeance");
  const [adding, setAdding] = useState(false);
  const [updateFailed, setUpdateFailed] = useState(false);
  const [addFailed, setAddFailed] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; label: string } | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const { status: aiStatus } = useAiModelSettings();

  const toggleDone = (id: string, done: boolean) => {
    update(id, { done })
      .then(() => setUpdateFailed(false))
      .catch(() => setUpdateFailed(true));
  };

  const handleAdd = async () => {
    const label = draftLabel.trim();
    const date = draftDate.trim();
    if (!label || !date) return;
    setAdding(true);
    setAddFailed(false);
    try {
      await add(label, date, draftKind);
      setDraftLabel("");
      setDraftDate("");
      setDraftKind("echeance");
    } catch {
      // La saisie reste en place : rien n'est perdu, l'avocat peut réessayer.
      setAddFailed(true);
    } finally {
      setAdding(false);
    }
  };

  const handleKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      void handleAdd();
    }
  };

  return (
    <Panel>
      <PanelHeader title="Calendrier procédural" />
      <div className="px-5 py-4 space-y-3">
        {loading && (
          <div className="flex items-center gap-2 py-2 text-muted-foreground">
            <Loader2 size={13} strokeWidth={1.5} className="animate-spin" />
            <span className="text-[12px]">Chargement…</span>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 text-[12px] text-amber-700 dark:text-amber-400">
            <AlertCircle size={13} strokeWidth={1.5} />
            {messageUtilisateur(error, "Les échéances n'ont pas pu être chargées.")}
          </div>
        )}

        {updateFailed && (
          <p role="alert" className="text-[12px] text-foreground">
            La modification n'a pas été enregistrée. Réessayez.
          </p>
        )}

        {!loading && !error && list.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-4 text-center">
            <CalendarClock size={18} strokeWidth={1.5} className="text-muted-foreground/40" />
            <p className="text-[12.5px] text-muted-foreground">Aucune échéance</p>
          </div>
        )}

        {!loading && list.length > 0 && (
          <ul className="space-y-3">
            {list.map((deadline) => {
              const done = deadline.done_at !== null;
              const rel = done ? null : relativeDayLabel(deadline.due_date);
              const late = done ? null : overdueLabel(deadline.due_date);
              return (
                <li
                  key={deadline.id}
                  className="flex items-start gap-2 group"
                >
                  {/* Date badge */}
                  <div className="flex-shrink-0 flex flex-col items-center min-w-[42px]">
                    <span className="text-xs font-mono font-medium text-foreground leading-tight">
                      {formatDate(deadline.due_date)}
                    </span>
                    {rel && (
                      <span className="text-xs text-muted-foreground">{rel}</span>
                    )}
                    {late && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-foreground">
                        <AlertTriangle size={11} strokeWidth={1.5} aria-hidden="true" className="text-error" />
                        {late}
                      </span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <span
                      className={`block text-[12.5px] leading-snug truncate ${done ? "text-muted-foreground line-through" : "text-foreground"}`}
                    >
                      {deadline.label}
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="text-xs text-muted-foreground">{DEADLINE_KIND_LABELS[deadline.kind]}</span>
                      <label className="inline-flex min-h-6 items-center gap-1.5 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={done}
                          onChange={() => toggleDone(deadline.id, !done)}
                          aria-label={`Marquer « ${deadline.label} » comme ${done ? "non faite" : "faite"}`}
                          className="size-3.5 rounded-sm border-border accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                        Fait
                      </label>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingDelete({ id: deadline.id, label: deadline.label })}
                    className="size-8 hit-44 grid place-items-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 flex-shrink-0 rounded-md text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-all"
                    aria-label={`Supprimer l'échéance « ${deadline.label} »`}
                  >
                    <Trash2 size={12} strokeWidth={1.5} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {caseId && (
          <div className="pt-1 border-t border-border space-y-2">
            {suggesting ? (
              <>
                <DeadlineSuggestions
                  caseId={caseId}
                  onAdd={(s) =>
                    add(s.label, s.date, s.kind, { source_document_id: s.documentId, source_excerpt: s.excerpt })
                  }
                />
                <Button type="button" variant="ghost" size="sm" onClick={() => setSuggesting(false)}>
                  Fermer
                </Button>
              </>
            ) : (
              <Button type="button" variant="outline" size="sm" onClick={() => setSuggesting(true)}>
                <FileSearch strokeWidth={1.5} aria-hidden="true" />
                Proposer depuis les pièces
              </Button>
            )}
            {aiStatus === "online" ? (
              <p className="text-[11.5px] text-muted-foreground">{DEADLINE_SUGGEST_ONLINE_NOTE}</p>
            ) : null}
          </div>
        )}

        {/* Add deadline input */}
        <div className="pt-1 border-t border-border space-y-1.5">
          {addFailed && (
            <p role="alert" className="text-[12px] text-foreground">
              L'échéance n'a pas été enregistrée. Vérifiez la saisie et réessayez.
            </p>
          )}
          <input
            type="text"
            value={draftLabel}
            onChange={(e) => setDraftLabel(e.target.value)}
            onKeyDown={handleKey}
            aria-label="Libellé de l'échéance"
            placeholder="Libellé de l'échéance…"
            disabled={adding}
            className="w-full min-h-6 text-[12.5px] text-foreground placeholder:text-muted-foreground bg-transparent rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          />
          <select
            aria-label="Type de l'échéance"
            value={draftKind}
            onChange={(e) => setDraftKind(e.target.value as DeadlineKind)}
            disabled={adding}
            className="w-full min-h-6 text-xs text-foreground bg-transparent rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {DEADLINE_KINDS.map((k) => (
              <option key={k} value={k}>
                {DEADLINE_KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2">
            <input
              type="date"
              aria-label="Date de l'échéance"
              value={draftDate}
              onChange={(e) => setDraftDate(e.target.value)}
              disabled={adding}
              className="flex-1 min-h-6 text-xs text-foreground bg-transparent rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 [color-scheme:light] dark:[color-scheme:dark]"
            />
            <button
              type="button"
              onClick={() => void handleAdd()}
              disabled={!draftLabel.trim() || !draftDate || adding}
              className="size-8 hit-44 flex-shrink-0 inline-flex items-center justify-center rounded-md border border-border hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              aria-label="Ajouter l'échéance"
            >
              {adding ? (
                <Loader2 size={11} strokeWidth={1.5} className="animate-spin text-muted-foreground" />
              ) : (
                <Plus size={12} strokeWidth={1.5} className="text-muted-foreground" />
              )}
            </button>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title="Supprimer cette échéance ?"
        description={
          pendingDelete
            ? `« ${pendingDelete.label} » sera retirée du calendrier de l'affaire et de l'agenda. Cette action est définitive.`
            : ""
        }
        confirmLabel="Supprimer"
        destructive
        failureMessage="L'échéance n'a pas été supprimée. Réessayez."
        onConfirm={() => (pendingDelete ? remove(pendingDelete.id) : undefined)}
      />
    </Panel>
  );
}

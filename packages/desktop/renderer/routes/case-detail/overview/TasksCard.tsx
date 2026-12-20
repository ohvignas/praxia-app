/**
 * TasksCard — real CRUD tasks for a case.
 * Data source: GET/POST /v1/cases/:id/tasks, PATCH/DELETE ./:taskId
 */
import { useState, useRef, type KeyboardEvent } from "react";
import { Check, Trash2, Plus, ListChecks, AlertCircle, Loader2 } from "lucide-react";
import { Panel, PanelHeader } from "@/components/common/Panel";
import type { UseCaseTasksResult } from "@/hooks/useCaseTasks";
import { messageUtilisateur } from "@/lib/api/user-message";

interface TasksCardProps {
  tasks: UseCaseTasksResult;
}

export function TasksCard({ tasks }: TasksCardProps) {
  const { tasks: list, loading, error, add, toggle, remove } = tasks;
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [addFailed, setAddFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleAdd = async () => {
    const title = draft.trim();
    if (!title) return;
    setAdding(true);
    setAddFailed(false);
    try {
      await add(title);
      setDraft("");
      inputRef.current?.focus();
    } catch {
      // La saisie reste en place pour réessayer.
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
      <PanelHeader title="Tâches de l'affaire" />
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
            {messageUtilisateur(error, "Les tâches n'ont pas pu être chargées.")}
          </div>
        )}

        {!loading && !error && list.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-4 text-center">
            <ListChecks size={18} strokeWidth={1.5} className="text-muted-foreground/40" />
            <p className="text-[12.5px] text-muted-foreground">Aucune tâche</p>
          </div>
        )}

        {!loading && list.length > 0 && (
          <ul className="space-y-3">
            {list.map((task) => (
              <li
                key={task.id}
                className="flex items-center gap-2 group"
              >
                <button
                  type="button"
                  onClick={() => void toggle(task.id, !task.done)}
                  className="size-8 hit-44 flex-shrink-0 grid place-items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={task.done ? `Marquer « ${task.title} » comme non faite` : `Marquer « ${task.title} » comme faite`}
                >
                  <span
                    className={[
                      "w-4 h-4 rounded border flex items-center justify-center transition-colors",
                      task.done
                        ? "border-success bg-success"
                        : "border-border group-hover:border-muted-foreground/40",
                    ].join(" ")}
                  >
                    {task.done && <Check size={10} strokeWidth={2.5} className="text-primary-foreground" />}
                  </span>
                </button>
                <span
                  className={[
                    "flex-1 text-[12.5px] leading-snug",
                    task.done
                      ? "line-through text-muted-foreground"
                      : "text-foreground",
                  ].join(" ")}
                >
                  {task.title}
                </span>
                <button
                  type="button"
                  onClick={() => void remove(task.id)}
                  className="size-8 hit-44 grid place-items-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 rounded-md text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-all"
                  aria-label={`Supprimer la tâche « ${task.title} »`}
                >
                  <Trash2 size={12} strokeWidth={1.5} />
                </button>
              </li>
            ))}
          </ul>
        )}

        {addFailed && (
          <p role="alert" className="text-[12px] text-foreground">
            La tâche n'a pas été enregistrée. Réessayez.
          </p>
        )}

        {/* Add task input */}
        <div className="flex items-center gap-2 pt-1 border-t border-border">
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKey}
            aria-label="Nouvelle tâche"
            placeholder="Ajouter une tâche…"
            disabled={adding}
            className="flex-1 min-h-6 text-[12.5px] text-foreground placeholder:text-muted-foreground bg-transparent rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          />
          <button
            type="button"
            onClick={() => void handleAdd()}
            disabled={!draft.trim() || adding}
            className="size-8 hit-44 flex-shrink-0 inline-flex items-center justify-center rounded-md border border-border hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            aria-label="Ajouter"
          >
            {adding ? (
              <Loader2 size={11} strokeWidth={1.5} className="animate-spin text-muted-foreground" />
            ) : (
              <Plus size={12} strokeWidth={1.5} className="text-muted-foreground" />
            )}
          </button>
        </div>
      </div>
    </Panel>
  );
}

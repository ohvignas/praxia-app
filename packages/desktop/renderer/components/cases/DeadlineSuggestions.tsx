/**
 * DeadlineSuggestions — dates trouvées dans les pièces de l'affaire.
 * Le serveur n'envoie que des dates dont l'extrait a été retrouvé dans la pièce citée ;
 * rien n'est enregistré sans le clic « Ajouter ».
 */
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PieceCitationButton } from "@/components/citations/PieceCitationButton";
import { useElapsedSeconds } from "@/hooks/useElapsedSeconds";
import { suggestDeadlines, type DeadlineSuggestion } from "@/lib/api/caseDeadlines";
import { DEADLINE_KIND_LABELS } from "@/lib/deadline-kinds";
import { parseLocalDay } from "@/lib/dates/local-day";

interface DeadlineSuggestionsProps {
  caseId: string;
  /** Crée l'échéance (avec sa pièce et son extrait) et rafraîchit le calendrier. */
  onAdd: (suggestion: DeadlineSuggestion) => Promise<void>;
}

type Phase = "loading" | "ready" | "error";

const rowKey = (s: DeadlineSuggestion) => `${s.date}|${s.kind}|${s.documentId}|${s.label}`;

function formatDate(isoDate: string): string {
  return parseLocalDay(isoDate).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}

export function DeadlineSuggestions({ caseId, onAdd }: DeadlineSuggestionsProps) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [items, setItems] = useState<DeadlineSuggestion[]>([]);
  const [hadItems, setHadItems] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [addFailed, setAddFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const seconds = useElapsedSeconds(phase === "loading");

  useEffect(() => {
    setPhase("loading");
    const controller = new AbortController();
    // Le départ est différé d'un tour : en développement, React monte l'effet deux fois de suite
    // (StrictMode) et le premier montage est annulé avant d'avoir lancé la lecture des pièces.
    const timer = setTimeout(() => {
      suggestDeadlines(caseId, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setItems(res.data);
          setHadItems(res.data.length > 0);
          setPhase("ready");
        })
        .catch(() => {
          if (!controller.signal.aborted) setPhase("error");
        });
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [caseId, attempt]);

  const remove = useCallback((key: string) => setItems((prev) => prev.filter((s) => rowKey(s) !== key)), []);

  const add = async (suggestion: DeadlineSuggestion) => {
    const key = rowKey(suggestion);
    setBusyKey(key);
    setAddFailed(false);
    try {
      await onAdd(suggestion);
      // La même échéance (même date, même type) citée par une autre pièce est désormais au calendrier.
      setItems((prev) =>
        prev.filter((s) => rowKey(s) !== key && !(s.date === suggestion.date && s.kind === suggestion.kind)),
      );
    } catch {
      setAddFailed(true);
    } finally {
      setBusyKey(null);
    }
  };

  if (phase === "loading") {
    return (
      <div className="flex items-center gap-2 py-2 text-muted-foreground">
        <Loader2 size={13} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
        <span role="status" className="text-[12px]">
          Lecture des pièces…
        </span>
        <span aria-hidden="true" className="text-xs tabular-nums">{`${seconds} s`}</span>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-[12px] text-foreground">
          La lecture des pièces a échoué. Réessayez dans un instant.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
          Réessayer
        </Button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <p className="text-[12.5px] text-muted-foreground">
        {hadItems ? "Toutes les dates ont été traitées." : "Aucune date trouvée dans les pièces."}
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <h3 className="text-[12.5px] font-medium text-foreground">Dates trouvées dans les pièces</h3>
      {addFailed && (
        <p role="alert" className="text-[12px] text-foreground">
          L'échéance n'a pas été ajoutée. Réessayez.
        </p>
      )}
      <ul className="space-y-3">
        {items.map((s) => {
          const key = rowKey(s);
          const busy = busyKey === key;
          return (
            <li key={key} className="space-y-1 rounded-md border border-border p-2.5">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-xs font-mono font-medium text-foreground">{formatDate(s.date)}</span>
                <span className="text-xs text-muted-foreground">{DEADLINE_KIND_LABELS[s.kind]}</span>
              </div>
              <p className="text-[12.5px] leading-snug text-foreground">{s.label}</p>
              <p className="text-xs italic leading-snug text-muted-foreground">{`« ${s.excerpt} »`}</p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <PieceCitationButton
                  caseId={caseId}
                  label={s.documentName}
                  documentId={s.documentId}
                  passage={s.excerpt}
                />
                <span className="ml-auto flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => remove(key)}
                    aria-label={`Ignorer « ${s.label} »`}
                  >
                    Ignorer
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void add(s)}
                    aria-label={`Ajouter « ${s.label} » au calendrier`}
                  >
                    Ajouter
                  </Button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

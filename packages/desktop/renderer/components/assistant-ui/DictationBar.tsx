import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { UseDictationResult } from "@/hooks/useDictation";
import { VoiceWaveform } from "@/components/assistant-ui/VoiceWaveform";
import { cn } from "@/lib/cn";
import { messageUtilisateur } from "@/lib/api/user-message";

/** Dictée intégrée au composer : ondes / chargement / erreur dans le bloc de saisie. */
export function ComposerDictationInline({
  dictation,
  onCancelRecording,
  onDismissError,
  className,
}: {
  dictation: UseDictationResult;
  onCancelRecording: () => void;
  onDismissError: () => void;
  className?: string;
}) {
  const { status, levels, error } = dictation;
  const busy = status === "loading-model" || status === "transcribing";

  if (status === "recording") {
    return (
      <div
        className={cn(
          "flex min-h-9 flex-1 items-center gap-2 rounded-md border border-input bg-background px-3 py-2",
          className,
        )}
        role="status"
        aria-live="polite"
      >
        <VoiceWaveform levels={levels} className="shrink-0" />
        <span className="flex-1 text-sm text-foreground">Parlez…</span>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-7 shrink-0"
          onClick={onCancelRecording}
          aria-label="Annuler la dictée"
        >
          <X className="size-3.5" strokeWidth={1.5} />
        </Button>
      </div>
    );
  }

  if (busy) {
    return (
      <div
        className={cn(
          "flex min-h-9 flex-1 items-center gap-2 rounded-md border border-input bg-background px-3 py-2",
          className,
        )}
        role="status"
        aria-live="polite"
      >
        <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" strokeWidth={1.5} />
        <span className="text-sm text-muted-foreground">
          {status === "loading-model"
            ? "Chargement du modèle de dictée…"
            : "Transcription locale en cours…"}
        </span>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className={cn(
          "flex min-h-9 flex-1 items-center gap-2 rounded-md border border-destructive/40 bg-background px-3 py-2",
          className,
        )}
        role="alert"
      >
        <span className="flex-1 text-sm text-destructive">{messageUtilisateur(error, "La dictée a échoué. Réessayez.")}</span>
        <Button type="button" size="sm" variant="ghost" className="h-7 shrink-0" onClick={onDismissError}>
          Fermer
        </Button>
      </div>
    );
  }

  return null;
}

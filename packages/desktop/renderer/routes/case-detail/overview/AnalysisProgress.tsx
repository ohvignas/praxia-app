import { AlertTriangle, Loader2, Square } from "lucide-react";

/** « Arrêter » d'une carte d'analyse en cours. `subject` : « la synthèse », « les forces et faiblesses »… */
export function StopAnalysisAction({ subject, onStop }: { subject: string; onStop: () => void }) {
  return (
    <button
      type="button"
      onClick={onStop}
      className="-mr-1 inline-flex min-h-6 items-center gap-1 rounded-md px-1 text-[12px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
      aria-label={`Arrêter ${subject}`}
      title={`Arrêter ${subject}`}
    >
      <Square size={11} strokeWidth={1.5} />
      Arrêter
    </button>
  );
}

/** Attente du premier texte : la phase est annoncée une fois, le compteur (chaque seconde) reste hors zone vivante. */
export function AnalysisWaiting({ elapsedSeconds }: { elapsedSeconds: number }) {
  return (
    <div className="flex items-center gap-2 py-4 text-muted-foreground">
      <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
      <span className="text-[12.5px]">
        <span role="status">Lecture des pièces de l&apos;affaire…</span>{" "}
        <span aria-hidden="true">{`${elapsedSeconds} s`}</span>
      </span>
    </div>
  );
}

/** Le modèle s'est arrêté faute de place : le texte est incomplet et n'a pas été enregistré. */
export function TruncatedAnalysisNotice() {
  return (
    <div role="alert" className="not-prose mt-3 flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-[12.5px] text-foreground">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={1.5} aria-hidden="true" />
      <p>Texte coupé avant la fin : cette analyse incomplète n&apos;est pas enregistrée. Relancez-la.</p>
    </div>
  );
}

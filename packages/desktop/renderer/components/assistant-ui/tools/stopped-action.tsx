import { useStopOutcomes, type StopOutcome } from "@/lib/agent/stop-outcomes-store";

/**
 * Écriture validée (création d'affaire, de document, envoi) puis « Arrêter » : une écriture déjà lancée n'est pas
 * interrompue, mais rien ne garantit qu'elle a réussi (échec après l'arrêt, écriture encore en cours, écriture jamais
 * lancée). La carte ne dit que l'issue constatée par le serveur (réponse de /stop, par toolCallId) ; sans issue
 * connue, un texte neutre renvoie à l'affaire.
 */
export const STOPPED_ACTION_TEXTS = {
  unknown: "Arrêt demandé. Une action déjà lancée n'est pas interrompue : vérifiez le résultat dans l'affaire.",
  succeeded: "Arrêt demandé : l'action déjà lancée a été menée à son terme.",
  failed: "Arrêt demandé : l'action déjà lancée a échoué. Vérifiez l'affaire avant de la relancer.",
  running:
    "Arrêt demandé : l'action déjà lancée était encore en cours après 30 secondes. Vérifiez le résultat dans l'affaire.",
} as const satisfies Record<StopOutcome | "unknown", string>;

export function stoppedActionNotice(p: {
  approval: { approved?: boolean | undefined } | undefined;
  result: unknown;
  status: { type: string; reason?: string };
  outcome?: StopOutcome | undefined;
}): string | null {
  if (!(p.approval?.approved === true && p.result === undefined && p.status.type === "incomplete")) return null;
  return STOPPED_ACTION_TEXTS[p.outcome ?? "unknown"];
}

export function StoppedActionNotice({ title, toolCallId }: { title: string; toolCallId: string }) {
  const outcome = useStopOutcomes((s) => s.byToolCall[toolCallId]);
  return (
    <div className="my-1 rounded-lg border border-border bg-card p-3 text-sm">
      <div className="font-medium text-foreground">{title}</div>
      <p className="mt-1 text-xs text-muted-foreground">{STOPPED_ACTION_TEXTS[outcome ?? "unknown"]}</p>
    </div>
  );
}

// packages/desktop/renderer/components/agent-builder/TestRunPanel.tsx
import { useState } from "react";
import { X, Loader2, Check, AlertCircle, MinusCircle } from "lucide-react";
import type { RunEvent } from "@/lib/api/agents";
import { summarizeOutput, runOutcome } from "@/lib/agents/summarize";

function StepRow({ e }: { e: RunEvent }) {
  const [showRaw, setShowRaw] = useState(false);
  return (
    <li className="text-[12.5px]">
      <div className={"flex items-center gap-2 " + (e.type === "node-skipped" ? "text-muted-foreground" : "text-foreground")}>
        {e.type === "node-error" ? <AlertCircle size={13} className="text-destructive" /> : e.type === "node-done" ? <Check size={13} className="text-emerald-600 dark:text-emerald-400" /> : e.type === "node-skipped" ? <MinusCircle size={13} className="text-muted-foreground" /> : <Loader2 size={13} className="animate-spin text-muted-foreground" />}
        {e.label}{e.type === "node-skipped" && <span className="text-[11px]">· désactivé, sauté</span>}
      </div>
      {e.type === "node-error" && <p className="ml-5 text-[11.5px] text-destructive">{e.error}</p>}
      {e.type === "node-done" && e.output !== undefined && (
        <div className="ml-5 mt-1">
          <p className="text-[11.5px] text-muted-foreground">{summarizeOutput(e.output)}</p>
          <button type="button" onClick={() => setShowRaw((s) => !s)} className="text-[10.5px] text-muted-foreground/70 hover:text-foreground">{showRaw ? "Masquer" : "Avancé"}</button>
          {showRaw && <pre className="mt-1 text-[10.5px] text-muted-foreground bg-muted/50 rounded p-1.5 overflow-x-auto">{JSON.stringify(e.output, null, 2).slice(0, 600)}</pre>}
        </div>
      )}
    </li>
  );
}

export function TestRunPanel({ events, running, onClose }: { events: RunEvent[]; running: boolean; onClose: () => void }) {
  const final = events.find((e) => e.type === "run-done");
  const steps = events.filter((e) => e.type !== "run-done");
  return (
    <div className="absolute right-4 top-4 z-20 w-[340px] max-h-[80%] overflow-auto rounded-lg border border-border bg-card shadow-lg">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-border">
        <span className="text-[13px] font-medium text-foreground inline-flex items-center gap-1.5">
          {running && <Loader2 size={13} className="animate-spin" />} Exécution de test
        </span>
        <button type="button" aria-label="Fermer" onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={14} strokeWidth={1.5} /></button>
      </div>
      <ol className="p-3 space-y-2">
        {steps.length === 0 && <li className="text-[12.5px] text-muted-foreground">Démarrage…</li>}
        {steps.map((e, i) => <StepRow key={i} e={e} />)}
      </ol>
      {final && (() => {
        const outcome = runOutcome(events);
        const color = outcome.state === "error" ? "text-destructive" : outcome.state === "partial" ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400";
        const label = outcome.state === "error"
          ? "Échec : voir les erreurs ci-dessus"
          : outcome.state === "partial"
            ? `Exécution partielle : ${outcome.stubCount} bloc${outcome.stubCount > 1 ? "s" : ""} non branché${outcome.stubCount > 1 ? "s" : ""}`
            : "Exécution réussie";
        return (
          <div className={"px-4 py-2.5 border-t border-border text-[12px] font-medium " + color}>
            {label}
          </div>
        );
      })()}
    </div>
  );
}

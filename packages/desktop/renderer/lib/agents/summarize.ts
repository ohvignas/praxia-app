// packages/desktop/renderer/lib/agents/summarize.ts
import type { RunEvent } from "@/lib/api/agents";

export interface RunOutcome {
  state: "success" | "partial" | "error";
  stubCount: number;
}

// Détermine l'issue honnête d'un run de test : "partial" si des blocs non branchés
// (stubs) ont "tourné" sans rien faire — on ne prétend pas "réussi".
export function runOutcome(events: RunEvent[]): RunOutcome {
  const final = events.find((e) => e.type === "run-done");
  if (final && final.status === "error") return { state: "error", stubCount: 0 };
  const stubCount = events.filter(
    (e) => e.type === "node-done" && !!e.output && typeof e.output === "object" && (e.output as Record<string, unknown>).stub === true,
  ).length;
  return { state: stubCount > 0 ? "partial" : "success", stubCount };
}

export function summarizeOutput(output: unknown): string {
  if (output === undefined || output === null) return "Aucune donnée";
  if (typeof output !== "object") return String(output);
  const o = output as Record<string, unknown>;
  if (Array.isArray(o.results)) return `✅ ${o.results.length} résultat${o.results.length > 1 ? "s" : ""} trouvé${o.results.length > 1 ? "s" : ""}`;
  if (typeof o.text === "string") return o.text.length > 90 ? o.text.slice(0, 90) + "…" : o.text;
  if (o.notified === true) return `✅ Notification envoyée${o.message ? ` : ${String(o.message)}` : ""}`;
  if (o.stub === true) return String(o.note ?? "Module non branché");
  if (o.trigger) return `Déclenché (${String(o.trigger)})`;
  const keys = Object.keys(o);
  return `${keys.length} champ${keys.length > 1 ? "s" : ""} : ${keys.slice(0, 4).join(", ")}`;
}

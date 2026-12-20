import { useEffect, useRef, useState } from "react";
import { Activity, X } from "lucide-react";
import { usePerformanceState } from "@/hooks/usePerformanceState";
import { usePerfDetail } from "@/hooks/usePerfDetail";
import { MemorySparkline } from "@/components/perf/MemorySparkline";
import { Button } from "@/components/ui/button";
import type { HealthLevel } from "@/praxia-bridge";
import { formatBytes, formatPercent } from "../../../electron/format-units";

// Tokens sémantiques success/warning/error ABSENTS du thème (cf. DESIGN.md : seul
// `destructive` existe) → on retombe sur les utilitaires emerald/amber/red, déjà
// employés ailleurs dans la TopBar (badge conformité, notifications).
const DOT: Record<HealthLevel, string> = {
  optimal: "bg-emerald-500",
  tendu: "bg-amber-500",
  bride: "bg-red-500",
};
const LABEL: Record<HealthLevel, string> = { optimal: "Optimal", tendu: "Tendu", bride: "Bridé" };

/** Pastille de santé mémoire + panneau de courbes temps réel (clic pour ouvrir). */
export function PerformanceHealthBadge() {
  const state = usePerformanceState();
  const [open, setOpen] = useState(false);
  const [quitting, setQuitting] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const { detail, history, refresh } = usePerfDetail(open);

  // Fermeture au clic extérieur + Échap (le panneau reste ouvert sinon, pour
  // regarder la courbe vivre — contrairement à un tooltip de survol).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Rien tant qu'aucun état reçu (hors Electron / avant le 1er push) — pas de faux signal.
  if (state === null) return null;

  const usedPct =
    detail && detail.totalBytes > 0 ? Math.round((detail.usedBytes / detail.totalBytes) * 100) : null;
  // Barre de proportion relative au plus gros consommateur (garde 1 pour éviter /0).
  const maxRss = detail ? Math.max(...detail.topApps.map((a) => a.rssBytes), 1) : 1;

  async function onQuit(name: string) {
    const bridge = window.praxia;
    if (!bridge?.quitApp) return;
    setQuitting(name);
    try {
      const res = await bridge.quitApp(name);
      if (res.ok) refresh(); // l'app a quitté → rafraîchit la liste
    } finally {
      setQuitting(null);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid="perf-badge"
        data-perf-level={state.level}
        aria-label={`Performance : ${LABEL[state.level]}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800/60 px-2.5 text-[12px] text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/30"
      >
        <span className={`size-2 rounded-full ${DOT[state.level]}`} />
        <Activity size={13} strokeWidth={1.5} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Détail des performances"
          className="absolute right-0 z-30 mt-1 w-80 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-3 text-sm shadow-lg"
        >
          {/* En-tête : niveau + raison + bouton fermer */}
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="flex items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-50">
                <span className={`size-2 rounded-full ${DOT[state.level]}`} />
                {LABEL[state.level]}
              </p>
              {state.reason ? (
                <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400">{state.reason}</p>
              ) : null}
            </div>
            <button
              type="button"
              aria-label="Fermer le panneau"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800"
            >
              <X size={14} strokeWidth={1.5} />
            </button>
          </div>

          {/* Courbe RAM temps réel */}
          <div className="mt-3">
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] uppercase tracking-wide text-zinc-400">Mémoire en direct</span>
              {usedPct !== null && (
                <span className="text-[13px] font-medium tabular-nums text-zinc-700 dark:text-zinc-300">
                  {formatPercent(usedPct)}
                  {detail ? (
                    <span className="ml-1 text-zinc-400">
                      ({formatBytes(detail.usedBytes)} / {formatBytes(detail.totalBytes)})
                    </span>
                  ) : null}
                </span>
              )}
            </div>
            <div className="mt-1.5">
              {history.length >= 2 ? (
                <MemorySparkline samples={history} level={state.level} />
              ) : (
                <p className="py-3 text-center text-[12px] text-zinc-400">Mesure en cours…</p>
              )}
            </div>
          </div>

          {/* Apps les plus gourmandes + bouton Fermer */}
          {detail && detail.topApps.length > 0 && (
            <div className="mt-3 border-t border-zinc-100 pt-2.5 dark:border-zinc-800">
              <p className="text-[11px] uppercase tracking-wide text-zinc-400">Applications les plus gourmandes</p>
              <ul className="mt-1.5 space-y-1">
                {detail.topApps.map((app) => (
                  <li key={app.name} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] text-zinc-700 dark:text-zinc-300">{app.name}</div>
                      <div className="mt-1 h-[3px] overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                        <div
                          className="h-full rounded-full bg-zinc-400 dark:bg-zinc-500"
                          style={{ width: `${Math.round((app.rssBytes / maxRss) * 100)}%` }}
                        />
                      </div>
                    </div>
                    <span className="shrink-0 text-[12px] tabular-nums text-zinc-500">{formatBytes(app.rssBytes)}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 shrink-0 px-2 text-[12px] text-zinc-500 hover:text-red-600"
                      disabled={quitting !== null}
                      onClick={() => void onQuit(app.name)}
                    >
                      {quitting === app.name ? "Fermeture…" : "Fermer"}
                    </Button>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[11px] leading-snug text-zinc-400">
                Estimation (RSS) — le classement est fiable, la valeur exacte non.
              </p>
            </div>
          )}

          {/* Conseils (poussés par l'advisor) */}
          {state.advices.length > 0 && (
            <ul className="mt-3 space-y-1 border-t border-zinc-100 pt-2.5 text-[13px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              {state.advices.map((a) => (
                <li key={a} className="flex gap-1.5">
                  <span aria-hidden="true">•</span>
                  <span>{a}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

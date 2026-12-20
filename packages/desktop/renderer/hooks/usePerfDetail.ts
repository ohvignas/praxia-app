import { useEffect, useRef, useState } from "react";
import type { PerfDetail } from "@/praxia-bridge";

/** Nombre d'échantillons gardés pour la courbe (~2 min à 2 s/échantillon). */
const HISTORY = 60;
const POLL_MS = 2_000;

export interface PerfDetailLive {
  /** Dernier détail reçu (RAM brute + apps gourmandes), null tant que rien. */
  detail: PerfDetail | null;
  /** Historique du ratio RAM utilisée (0..1) pour la courbe, du plus ancien au plus récent. */
  history: number[];
  /** Force un rafraîchissement immédiat (après avoir fermé une app). */
  refresh: () => void;
}

/**
 * Interroge `getPerfDetail` toutes les 2 s UNIQUEMENT quand `active` (panneau
 * ouvert) — l'énumération `ps` ne tourne pas en arrière-plan. Reconstitue la
 * courbe RAM côté renderer (le main ne garde pas d'historique). Best-effort : un
 * échec de poll est silencieux. Hors Electron (pas de pont), reste inerte.
 */
export function usePerfDetail(active: boolean): PerfDetailLive {
  const [detail, setDetail] = useState<PerfDetail | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const tickRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!active) return;
    const bridge = window.praxia;
    if (!bridge?.getPerfDetail) return;

    let alive = true;
    setHistory([]); // courbe fraîche à chaque ouverture
    setDetail(null);

    const tick = () => {
      void bridge
        .getPerfDetail!()
        .then((d) => {
          if (!alive) return;
          setDetail(d);
          setHistory((h) => {
            const ratio = d.totalBytes > 0 ? d.usedBytes / d.totalBytes : 0;
            const next = [...h, ratio];
            return next.length > HISTORY ? next.slice(next.length - HISTORY) : next;
          });
        })
        .catch(() => {
          /* best-effort : poll raté sans conséquence */
        });
    };
    tickRef.current = tick;

    tick();
    const id = window.setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [active]);

  return { detail, history, refresh: () => tickRef.current() };
}

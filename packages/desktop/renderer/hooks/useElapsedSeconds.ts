import { useEffect, useState } from "react";

/**
 * Secondes entières écoulées depuis que `active` est passé à `true`. Retombe à 0
 * dès que `active` repasse à `false`. Sert d'indicateur « toujours en vie »
 * pendant l'attente du 1er token d'un modèle local (Ollama) potentiellement lent.
 */
export function useElapsedSeconds(active: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!active) {
      setSeconds(0);
      return;
    }
    const startedAt = Date.now();
    const id = setInterval(() => {
      setSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [active]);
  return seconds;
}

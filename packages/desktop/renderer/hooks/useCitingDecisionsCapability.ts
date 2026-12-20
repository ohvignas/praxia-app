import { useEffect, useState } from "react";
import { getLegalLibraryCapabilities } from "@/lib/api/legal-library";

/** Relecture : serveur encore en chargement, échec passager, ou base remplacée à chaud pendant que la page est ouverte. */
export const CAPABILITY_RECHECK_MS = 60_000;

/**
 * Vrai seulement quand le serveur juridique annonce « décisions qui citent cet article » (index des citations entrantes
 * ET visas de décisions). Inconnu, erreur, ou `null` (bibliothèque hors ligne) : `false`, le bouton reste masqué. Relu
 * toutes les `CAPABILITY_RECHECK_MS` tant que la page est ouverte.
 */
export function useCitingDecisionsCapability(jurisdictionId: string | null): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    setAvailable(false);
    if (jurisdictionId === null) return;
    let alive = true;
    const check = (): void => {
      getLegalLibraryCapabilities(jurisdictionId)
        .then((res) => {
          if (alive) setAvailable(res.data.citingDecisions === true);
        })
        .catch(() => undefined);
    };
    check();
    const timer = setInterval(check, CAPABILITY_RECHECK_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [jurisdictionId]);
  return available;
}

import { useCallback, useEffect, useRef, useState } from "react";
import { getLegalLibraryStatus, type LegalLibraryStatusPackDto } from "@/lib/api/legal-library";

/** Returns the ISO string of the most-recently-checked pack, parsing each `checkedAt` at most once. */
function deriveLastSyncedAt(packs: readonly LegalLibraryStatusPackDto[]): string | null {
  let bestIso: string | null = null;
  let bestTime = -Infinity;
  for (const p of packs) {
    const iso = p.freshness?.checkedAt;
    if (!iso) continue;
    const time = Date.parse(iso);
    if (Number.isFinite(time) && time > bestTime) {
      bestTime = time;
      bestIso = iso;
    }
  }
  return bestIso;
}

interface LegalLibraryStatusState {
  /** True until the first fetch settles. */
  loading: boolean;
  /** Installed packs from the backend. null = backend unreachable. */
  packs: readonly LegalLibraryStatusPackDto[] | null;
  /** Juridictions servies par la bibliothèque en ligne. Vide si inconnu. */
  online: readonly string[];
  /** Convenience: the most-recent checkedAt across packs (ISO string). null when unavailable. */
  lastSyncedAt: string | null;
  /** True when backend was unreachable and we fell back to the fixture state. */
  fallbackToFixture: boolean;
  error: Error | null;
}

export interface UseLegalLibraryStatusResult extends LegalLibraryStatusState {
  /** Re-fetch the status (sans flash du skeleton) — ex. après la fin d'une installation de pack. */
  refresh: () => void;
  /**
   * Vrai quand au moins un pack installé a le palier case_law en attente
   * (jurisprudence encore en cours de téléchargement). Dérivé de pendingTiers.
   */
  caseLawPending: boolean;
}

export function useLegalLibraryStatus(): UseLegalLibraryStatusResult {
  const [state, setState] = useState<LegalLibraryStatusState>({
    loading: true,
    packs: null,
    online: [],
    lastSyncedAt: null,
    fallbackToFixture: false,
    error: null,
  });
  // Garde anti-race : seule la requête la plus récente applique son résultat.
  const requestId = useRef(0);

  const load = useCallback(() => {
    const id = ++requestId.current;
    getLegalLibraryStatus()
      .then((res) => {
        if (id !== requestId.current) return;
        setState({
          loading: false,
          packs: res.packs,
          online: res.online ?? [],
          lastSyncedAt: deriveLastSyncedAt(res.packs),
          fallbackToFixture: false,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (id !== requestId.current) return;
        const error = err instanceof Error ? err : new Error(String(err));
        console.warn("[useLegalLibraryStatus] /v1/legal-library/status failed:", error);
        setState({
          loading: false,
          packs: null,
          online: [],
          lastSyncedAt: null,
          fallbackToFixture: true,
          error,
        });
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const caseLawPending =
    state.packs !== null && state.packs.some((p) => p.pendingTiers?.includes("case_law") === true);

  return { ...state, refresh: load, caseLawPending };
}

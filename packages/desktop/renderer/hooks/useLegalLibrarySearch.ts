import { useCallback, useEffect, useState } from "react";
import { describeLegalSearchError } from "@/lib/api/legal-errors";
import { searchLegalLibrary, type LegalSearchHitDto } from "@/lib/api/legal-library";

export interface UseLegalLibrarySearchResult {
  hits: LegalSearchHitDto[];
  loading: boolean;
  /**
   * Recherche refusée ou en échec : phrase pour l'avocat (jamais `null` sur un échec, pour ne jamais laisser croire à
   * « Aucun résultat ») ; `null` sinon.
   */
  error: string | null;
  /** L'échec est passager (réseau, service, délai, quota) : « Réessayer » a un sens. Faux pour un refus avant envoi. */
  retryable: boolean;
  /** Offre gratuite : l'écran propose d'ouvrir la page d'abonnement. */
  subscribe: boolean;
  /** Relance la même recherche. */
  retry: () => void;
  /** Avertissement du backend sur la recherche réellement lancée (nom retiré avant l'envoi) ; `null` sinon. */
  notice: string | null;
}

/** Filtres avancés additionnels (hors `sourceKinds`, déjà porté en argument). */
export interface UseLegalLibrarySearchFilters {
  codeTitle?: string;
  /** YYYY-MM-DD */
  fromDate?: string;
  toDate?: string;
}

const SEARCH_TIMEOUT_MS = 30_000;

/**
 * Debounced (250 ms) FTS5 search over the installed legal pack.
 * Returns no hits when the query is shorter than 2 chars or no jurisdiction is
 * selected. Stale in-flight requests are cancelled when the query, the
 * `sourceKinds` facet, or the advanced `filters` change. An empty `sourceKinds`
 * array means "no source filter". `filters` (code/title, date range) are
 * optional and rétro-compatibles (les appelants existants peuvent les omettre).
 */
export function useLegalLibrarySearch(
  jurisdictionId: string | null,
  query: string,
  sourceKinds: readonly string[] = [],
  filters?: UseLegalLibrarySearchFilters,
  /** Bibliothèque installée sur ce poste ou servie en ligne : le message d'une panne en dépend. */
  source: "local" | "online" = "online",
): UseLegalLibrarySearchResult {
  const [hits, setHits] = useState<LegalSearchHitDto[]>([]);
  // Vrai dès le premier affichage quand la recherche est déjà remplie : sinon l'écran annoncerait « pas trouvé » avant la réponse.
  const [loading, setLoading] = useState(jurisdictionId !== null && query.trim().length >= 2);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [subscribe, setSubscribe] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // Stable identity for the dependency array regardless of array reference churn.
  const sourceKindsKey = [...sourceKinds].sort().join(",");
  const codeTitle = filters?.codeTitle?.trim() ?? "";
  const fromDate = filters?.fromDate ?? "";
  const toDate = filters?.toDate ?? "";

  useEffect(() => {
    const q = query.trim();
    if (jurisdictionId === null || q.length < 2) {
      setHits([]);
      setLoading(false);
      setError(null);
      setRetryable(false);
      setSubscribe(false);
      setNotice(null);
      return;
    }

    const kinds = sourceKindsKey.length > 0 ? sourceKindsKey.split(",") : [];
    const apiFilters = {
      ...(kinds.length > 0 ? { sourceKinds: kinds } : {}),
      ...(codeTitle.length > 0 ? { codeTitle } : {}),
      ...(fromDate.length > 0 ? { fromDate } : {}),
      ...(toDate.length > 0 ? { toDate } : {}),
    };
    const hasFilters = Object.keys(apiFilters).length > 0;

    setLoading(true);
    let cancelled = false;
    // Annulée à la saisie suivante (une seule recherche à la fois sur le quota du serveur juridique) et bornée dans le
    // temps : au-delà, « délai dépassé » plutôt qu'un chargement sans fin (le serveur borne l'appel distant à 15 s).
    const controller = new AbortController();
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      deadline = setTimeout(
        () => controller.abort(new DOMException("La recherche a dépassé le délai.", "TimeoutError")),
        SEARCH_TIMEOUT_MS,
      );
      searchLegalLibrary(jurisdictionId, q, 30, hasFilters ? apiFilters : undefined, { signal: controller.signal })
        .then((r) => {
          if (cancelled) return;
          // Réponse sans liste : `map` échoue, donc une panne affichée, jamais « Aucun résultat ». Un résultat sans citation reste lisible, mais ne désigne aucun article.
          setHits(r.data.map((h) => (typeof h.citation === "string" ? h : { ...h, citation: "" })));
          setError(null);
          setRetryable(false);
          setSubscribe(false);
          setNotice(r.notice ?? null);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setHits([]);
          setNotice(null);
          // Un refus ou une panne s'affiche toujours comme tel, jamais « Aucun résultat ».
          const view = describeLegalSearchError(err, { source });
          setError(view.message);
          setRetryable(view.retryable);
          setSubscribe(view.subscribe === true);
        })
        .finally(() => {
          clearTimeout(deadline);
          if (!cancelled) setLoading(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(deadline);
      controller.abort();
    };
  }, [jurisdictionId, query, sourceKindsKey, codeTitle, fromDate, toDate, attempt, source]);

  return { hits, loading, error, notice, retryable, subscribe, retry };
}

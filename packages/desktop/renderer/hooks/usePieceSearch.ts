import { useEffect, useState } from "react";
import { searchPieces, type PieceSearchHit } from "@/lib/api/search";

const MIN_CHARS = 3;
const DEBOUNCE_MS = 250;

interface Settled {
  query: string;
  hits: PieceSearchHit[];
  unavailable: boolean;
}

/**
 * Recherche dans le texte des pièces, avec délai. Moins de 3 caractères : aucune requête.
 * `loading` est dérivé de façon synchrone (pas de rendu intermédiaire « aucun résultat »),
 * et les résultats d'une ancienne saisie ne sont jamais renvoyés. `unavailable` = échec réel.
 */
export function usePieceSearch(q: string): { hits: PieceSearchHit[]; loading: boolean; unavailable: boolean } {
  const query = q.trim();
  const [settled, setSettled] = useState<Settled | null>(null);

  useEffect(() => {
    if (query.length < MIN_CHARS) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchPieces(query)
        .then((hits) => { if (!cancelled) setSettled({ query, hits, unavailable: false }); })
        .catch(() => { if (!cancelled) setSettled({ query, hits: [], unavailable: true }); });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  if (query.length < MIN_CHARS) return { hits: [], loading: false, unavailable: false };
  if (settled === null || settled.query !== query) return { hits: [], loading: true, unavailable: false };
  return { hits: settled.hits, loading: false, unavailable: settled.unavailable };
}

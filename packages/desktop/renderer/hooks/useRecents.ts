import { useCallback, useState } from "react";
import {
  pushRecentSearch,
  readRecentSearches,
  pushRecentArticle,
  readRecentArticles,
  type RecentArticle,
} from "@/lib/legal-library/recent-store";

export interface UseRecentsResult {
  searches: string[];
  articles: RecentArticle[];
  recordSearch: (query: string) => void;
  recordArticle: (article: RecentArticle) => void;
}

/**
 * Lecture réactive des récents (recherches + articles consultés) de la
 * bibliothèque. Le store est localStorage ; ce hook en tient une copie d'état et
 * la rafraîchit après chaque `record*` pour re-rendre l'écran d'accueil.
 */
export function useRecents(): UseRecentsResult {
  const [searches, setSearches] = useState<string[]>(() => readRecentSearches());
  const [articles, setArticles] = useState<RecentArticle[]>(() => readRecentArticles());

  const recordSearch = useCallback((query: string) => {
    pushRecentSearch(query);
    setSearches(readRecentSearches());
  }, []);

  const recordArticle = useCallback((article: RecentArticle) => {
    pushRecentArticle(article);
    setArticles(readRecentArticles());
  }, []);

  return { searches, articles, recordSearch, recordArticle };
}

// Persistance LOCALE (localStorage) des recherches récentes + derniers articles
// consultés de la bibliothèque juridique. Sert d'écran d'accueil de l'onglet
// Rechercher quand la requête est vide (point de départ utile, pas un vide).
// Best-effort : quota/mode privé/corruption → on perd juste les récents, jamais
// de throw.
const SEARCH_KEY = "praxia.legal.recentSearches";
const ARTICLE_KEY = "praxia.legal.recentArticles";
const MAX = 8;

export interface RecentArticle {
  id: string;
  title: string;
  citation: string;
}

function read<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function write<T>(key: string, list: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* quota / mode privé : on perd juste les récents */
  }
}

export function readRecentSearches(): string[] {
  return read<string>(SEARCH_KEY);
}

export function pushRecentSearch(query: string): void {
  const q = query.trim();
  if (q.length === 0) return;
  write(SEARCH_KEY, [q, ...readRecentSearches().filter((x) => x !== q)]);
}

export function readRecentArticles(): RecentArticle[] {
  return read<RecentArticle>(ARTICLE_KEY);
}

export function pushRecentArticle(article: RecentArticle): void {
  write(ARTICLE_KEY, [article, ...readRecentArticles().filter((x) => x.id !== article.id)]);
}

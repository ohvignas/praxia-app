import { useEffect, useState } from "react";
import { searchMailThreads, type MailThreadDto } from "@/lib/api/mail";

export interface MailSearchParams {
  q: string;
  accountId?: string;
  unread?: boolean;
  caseId?: string;
}

export interface UseMailSearchResult {
  /** null ⇒ pas de recherche active (afficher la liste du dossier). */
  results: MailThreadDto[] | null;
  searching: boolean;
}

/** Recherche débouncée (300 ms) sur /v1/mail/search. */
export function useMailSearch(params: MailSearchParams): UseMailSearchResult {
  const [results, setResults] = useState<MailThreadDto[] | null>(null);
  const [searching, setSearching] = useState(false);
  const { q, accountId, unread, caseId } = params;

  useEffect(() => {
    if (q.trim().length === 0) {
      setResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      searchMailThreads({ q, ...(accountId ? { accountId } : {}), ...(unread ? { unread } : {}), ...(caseId ? { caseId } : {}) })
        .then((r) => {
          if (cancelled) return;
          setResults(r.data);
          setSearching(false);
        })
        .catch(() => {
          if (cancelled) return;
          setResults([]);
          setSearching(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, accountId, unread, caseId]);

  return { results, searching };
}

import { useCallback, useEffect, useState } from "react";
import {
  createTimeEntry,
  deleteTimeEntry,
  listTimeEntries,
  type TimeEntry,
  type TimeEntryInput,
} from "@/lib/api/caseFees";

/** Même tri que le serveur : jour le plus récent d'abord, puis saisie la plus récente. */
function sortEntries(entries: TimeEntry[]): TimeEntry[] {
  return [...entries].sort((a, b) => b.work_date.localeCompare(a.work_date) || b.created_at.localeCompare(a.created_at));
}

export interface UseTimeEntriesResult {
  entries: TimeEntry[];
  loading: boolean;
  error: Error | null;
  add: (input: TimeEntryInput) => Promise<TimeEntry>;
  remove: (entryId: string) => Promise<void>;
}

export function useTimeEntries(caseId: string | undefined): UseTimeEntriesResult {
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!caseId) {
      setEntries([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    listTimeEntries(caseId)
      .then((res) => {
        if (cancelled) return;
        setEntries(sortEntries(res.data));
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err : new Error(String(err)));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [caseId]);

  const add = useCallback(
    async (input: TimeEntryInput) => {
      if (!caseId) throw new Error("Aucune affaire ouverte");
      const entry = await createTimeEntry(caseId, input);
      setEntries((prev) => sortEntries([...prev, entry]));
      return entry;
    },
    [caseId],
  );

  const remove = useCallback(
    async (entryId: string) => {
      if (!caseId) return;
      await deleteTimeEntry(caseId, entryId);
      setEntries((prev) => prev.filter((e) => e.id !== entryId));
    },
    [caseId],
  );

  return { entries, loading, error, add, remove };
}

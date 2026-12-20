import { useCallback, useEffect, useState } from "react";
import {
  listDeadlines,
  createDeadline,
  deleteDeadline,
  updateDeadline,
  type DeadlineKind,
  type DeadlineSource,
  type DeadlinePatch,
  type DeadlineSummary,
} from "@/lib/api/caseDeadlines";

export interface UseCaseDeadlinesResult {
  deadlines: DeadlineSummary[];
  loading: boolean;
  error: Error | null;
  add: (label: string, due_date: string, kind?: DeadlineKind, source?: DeadlineSource) => Promise<void>;
  update: (deadlineId: string, patch: DeadlinePatch) => Promise<void>;
  remove: (deadlineId: string) => Promise<void>;
}

export function useCaseDeadlines(caseId: string | undefined): UseCaseDeadlinesResult {
  const [deadlines, setDeadlines] = useState<DeadlineSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!caseId) {
      setDeadlines([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    listDeadlines(caseId)
      .then((res) => {
        if (cancelled) return;
        setDeadlines(res.data);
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
    async (label: string, due_date: string, kind?: DeadlineKind, source?: DeadlineSource) => {
      if (!caseId) return;
      const deadline = source
        ? await createDeadline(caseId, label, due_date, kind, source)
        : await createDeadline(caseId, label, due_date, kind);
      setDeadlines((prev) => {
        const next = [...prev, deadline];
        return next.sort((a, b) => a.due_date.localeCompare(b.due_date));
      });
    },
    [caseId],
  );

  const update = useCallback(
    async (deadlineId: string, patch: DeadlinePatch) => {
      if (!caseId) return;
      const updated = await updateDeadline(caseId, deadlineId, patch);
      setDeadlines((prev) =>
        prev.map((d) => (d.id === deadlineId ? updated : d)).sort((a, b) => a.due_date.localeCompare(b.due_date)),
      );
    },
    [caseId],
  );

  const remove = useCallback(
    async (deadlineId: string) => {
      if (!caseId) return;
      await deleteDeadline(caseId, deadlineId);
      setDeadlines((prev) => prev.filter((d) => d.id !== deadlineId));
    },
    [caseId],
  );

  return { deadlines, loading, error, add, update, remove };
}

import { useCallback, useEffect, useState } from "react";
import {
  createCaseNote,
  deleteCaseNote,
  listCaseNotes,
  updateCaseNote,
  type CaseNote,
  type CaseNoteInput,
  type CaseNotePatch,
} from "@/lib/api/caseNotes";

/** Même tri que le serveur : entretien le plus récent d'abord, sans date en dernier, puis création récente. */
function sortNotes(notes: CaseNote[]): CaseNote[] {
  return [...notes].sort((a, b) => {
    if ((a.met_at === null) !== (b.met_at === null)) return a.met_at === null ? 1 : -1;
    if (a.met_at !== b.met_at && a.met_at !== null && b.met_at !== null) return b.met_at.localeCompare(a.met_at);
    return b.created_at.localeCompare(a.created_at);
  });
}

export interface UseCaseNotesResult {
  notes: CaseNote[];
  loading: boolean;
  error: Error | null;
  add: (input: CaseNoteInput) => Promise<CaseNote>;
  update: (noteId: string, patch: CaseNotePatch) => Promise<CaseNote>;
  remove: (noteId: string) => Promise<void>;
}

export function useCaseNotes(caseId: string | undefined): UseCaseNotesResult {
  const [notes, setNotes] = useState<CaseNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!caseId) {
      setNotes([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    listCaseNotes(caseId)
      .then((res) => {
        if (cancelled) return;
        setNotes(res.data);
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
    async (input: CaseNoteInput) => {
      if (!caseId) throw new Error("Aucune affaire ouverte");
      const note = await createCaseNote(caseId, input);
      setNotes((prev) => sortNotes([...prev, note]));
      return note;
    },
    [caseId],
  );

  const update = useCallback(
    async (noteId: string, patch: CaseNotePatch) => {
      if (!caseId) throw new Error("Aucune affaire ouverte");
      const updated = await updateCaseNote(caseId, noteId, patch);
      setNotes((prev) => sortNotes(prev.map((n) => (n.id === noteId ? updated : n))));
      return updated;
    },
    [caseId],
  );

  const remove = useCallback(
    async (noteId: string) => {
      if (!caseId) return;
      await deleteCaseNote(caseId, noteId);
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
    },
    [caseId],
  );

  return { notes, loading, error, add, update, remove };
}

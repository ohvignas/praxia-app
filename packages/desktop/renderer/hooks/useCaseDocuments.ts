import { useCallback, useEffect, useRef, useState } from "react";
import { listCaseDocuments, mapDocumentDtoToPiece } from "@/lib/api/cases";
import type { PieceFixture } from "@/lib/fixtures/case-pieces";

export interface UseCaseDocumentsResult {
  data: readonly PieceFixture[];
  loading: boolean;
  error: Error | null;
  /** Re-fetch the document list (e.g. after an import or delete). */
  reload: () => void;
}

export function useCaseDocuments(id: string | undefined): UseCaseDocumentsResult {
  const [state, setState] = useState<Omit<UseCaseDocumentsResult, "reload">>({
    data: [],
    loading: true,
    error: null,
  });
  // Bumping this triggers the effect to re-run and re-fetch.
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  // Tracks the id we last showed the loading skeleton for — so a reload of the
  // SAME case (e.g. the 2s ingestion poll) refreshes silently instead of
  // blanking the table (which made the page flicker/jump).
  const loadedIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!id) {
      loadedIdRef.current = undefined;
      setState({ data: [], loading: false, error: null });
      return;
    }
    const isFirstLoadForCase = loadedIdRef.current !== id;
    loadedIdRef.current = id;
    let cancelled = false;
    // Only show the skeleton when switching cases; silent refresh otherwise.
    if (isFirstLoadForCase) setState({ data: [], loading: true, error: null });
    listCaseDocuments(id)
      .then((res) => {
        if (cancelled) return;
        // Par numéro de pièce ; à défaut (anciennes données), tri naturel par nom (Part 01 → Part 10).
        const byName = (a: PieceFixture, b: PieceFixture) =>
          a.name.localeCompare(b.name, "fr", { numeric: true, sensitivity: "base" });
        const data = res.data
          .map(mapDocumentDtoToPiece)
          .sort((a, b) =>
            a.pieceNumber !== undefined && b.pieceNumber !== undefined
              ? a.pieceNumber - b.pieceNumber || byName(a, b)
              : byName(a, b),
          );
        setState({ data, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const e = err instanceof Error ? err : new Error(String(err));
        // On a silent reload, keep the current rows; only surface a hard error
        // on the initial load of the case.
        setState((prev) =>
          isFirstLoadForCase ? { data: [], loading: false, error: e } : { ...prev, error: e },
        );
      });
    return () => {
      cancelled = true;
    };
  }, [id, nonce]);

  return { ...state, reload };
}

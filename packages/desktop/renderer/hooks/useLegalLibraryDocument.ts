import { useEffect, useState } from "react";
import { getLegalLibraryDocument, type LegalLibraryDocumentDto } from "@/lib/api/legal-library";

export interface UseLegalLibraryDocumentResult {
  loading: boolean;
  document: LegalLibraryDocumentDto | null;
  fallbackToFixture: boolean;
  error: Error | null;
}

export function useLegalLibraryDocument(params: {
  jurisdictionId: string | null;
  documentId: string | null;
}): UseLegalLibraryDocumentResult {
  const { jurisdictionId, documentId } = params;

  const [state, setState] = useState<UseLegalLibraryDocumentResult>({
    loading: jurisdictionId !== null && documentId !== null,
    document: null,
    fallbackToFixture: jurisdictionId === null || documentId === null,
    error: null,
  });

  useEffect(() => {
    if (jurisdictionId === null || documentId === null) {
      setState({ loading: false, document: null, fallbackToFixture: true, error: null });
      return;
    }

    let cancelled = false;
    setState({ loading: true, document: null, fallbackToFixture: false, error: null });

    getLegalLibraryDocument(jurisdictionId, documentId)
      .then((res) => {
        if (cancelled) return;
        setState({
          loading: false,
          document: res.document,
          fallbackToFixture: false,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const error = err instanceof Error ? err : new Error(String(err));
        console.warn("[useLegalLibraryDocument] document fetch failed:", error);
        setState({
          loading: false,
          document: null,
          fallbackToFixture: true,
          error,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [jurisdictionId, documentId]);

  return state;
}

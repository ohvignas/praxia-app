import { useEffect, useState } from "react";
import { getLegalLibraryToc, type LegalLibraryTocEntryDto } from "@/lib/api/legal-library";

export interface UseLegalLibraryTocResult {
  loading: boolean;
  entries: readonly LegalLibraryTocEntryDto[] | null;
  fallbackToFixture: boolean;
  error: Error | null;
}

export function useLegalLibraryToc(jurisdictionId: string | null): UseLegalLibraryTocResult {
  const [state, setState] = useState<UseLegalLibraryTocResult>({
    loading: jurisdictionId !== null,
    entries: null,
    fallbackToFixture: jurisdictionId === null,
    error: null,
  });

  useEffect(() => {
    if (jurisdictionId === null) {
      setState({ loading: false, entries: null, fallbackToFixture: true, error: null });
      return;
    }

    let cancelled = false;
    setState({ loading: true, entries: null, fallbackToFixture: false, error: null });

    getLegalLibraryToc(jurisdictionId)
      .then((res) => {
        if (cancelled) return;
        setState({
          loading: false,
          entries: res.data,
          fallbackToFixture: false,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const error = err instanceof Error ? err : new Error(String(err));
        console.warn("[useLegalLibraryToc] TOC fetch failed:", error);
        setState({
          loading: false,
          entries: null,
          fallbackToFixture: true,
          error,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [jurisdictionId]);

  return state;
}

import { useEffect, useState } from "react";
import { getLegalLibraryStats } from "@/lib/api/legal-library";

export interface LibraryStats {
  packVersion: string;
  totalDocuments: number;
  bySourceKind: Record<string, number>;
}

/** Stats du pack (sidecar serveur). 404 = calcul en cours → stats null, pas d'erreur. */
export function useLibraryStats(jurisdictionId: string): {
  stats: LibraryStats | null;
  loading: boolean;
} {
  const [stats, setStats] = useState<LibraryStats | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getLegalLibraryStats(jurisdictionId)
      .then((res) => {
        if (cancelled) return;
        setStats({
          packVersion: res.data.pack_version,
          totalDocuments: res.data.total_documents,
          bySourceKind: res.data.documents_by_source_kind,
        });
      })
      .catch(() => {
        if (!cancelled) setStats(null); // 404 stats_pending ou backend down : header dégradé
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [jurisdictionId]);
  return { stats, loading };
}

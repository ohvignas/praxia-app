import { useCallback, useEffect, useState } from "react";
import { getFeeAgreement, putFeeAgreement, type FeeAgreement, type FeeAgreementInput } from "@/lib/api/caseFees";

export interface UseFeeAgreementResult {
  /** null tant qu'aucune convention n'est enregistrée (ou pendant le chargement). */
  agreement: FeeAgreement | null;
  loading: boolean;
  error: Error | null;
  save: (input: FeeAgreementInput) => Promise<FeeAgreement>;
}

export function useFeeAgreement(caseId: string | undefined): UseFeeAgreementResult {
  const [agreement, setAgreement] = useState<FeeAgreement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!caseId) {
      setAgreement(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getFeeAgreement(caseId)
      .then((res) => {
        if (cancelled) return;
        setAgreement(res.data);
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

  const save = useCallback(
    async (input: FeeAgreementInput) => {
      if (!caseId) throw new Error("Aucune affaire ouverte");
      const saved = await putFeeAgreement(caseId, input);
      setAgreement(saved);
      return saved;
    },
    [caseId],
  );

  return { agreement, loading, error, save };
}

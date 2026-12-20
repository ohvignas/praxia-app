import { useCallback, useEffect, useState } from "react";
import { getScore, type ScoreDto } from "@/lib/api/score";
import { listCases, mapCaseDtoToFixture } from "@/lib/api/cases";
import { isCaseOpen } from "@/lib/cases/workflow-status";
import type { CaseFixture } from "@/lib/fixtures/cases";
import { complianceExplanation, isComplianceEvaluated } from "@/lib/compliance";

export interface DashboardSummary {
  /** Live cabinet compliance score (0–100). null = unavailable. */
  score: number | null;
  /** Vrai seulement si un signal de conformité a été mesuré ; sinon le score n'est pas affiché. */
  scoreEvaluated: boolean;
  /** Ce que mesure le score, quand on sait le dire ; sinon null. */
  scoreExplanation: string | null;
  /** Affaires en cours (clôturées exclues). null = unavailable. */
  activeCasesCount: number | null;
  /** Les 5 affaires en cours les plus récentes, de la plus récente à la plus ancienne. */
  recentCases: CaseFixture[];
}

export interface UseDashboardDataResult {
  data: DashboardSummary;
  loading: boolean;
  /** True when one or more fetches failed and we fell back to nulls (caller decides how to render). */
  hadFailures: boolean;
  errors: { score: Error | null; cases: Error | null };
  /** Relance les lectures (bouton « Réessayer »). */
  reload: () => void;
}

export function useDashboardData(): UseDashboardDataResult {
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const [state, setState] = useState<Omit<UseDashboardDataResult, "reload">>({
    data: { score: null, scoreEvaluated: false, scoreExplanation: null, activeCasesCount: null, recentCases: [] },
    loading: true,
    hadFailures: false,
    errors: { score: null, cases: null },
  });

  useEffect(() => {
    let cancelled = false;
    if (attempt > 0) setState((prev) => ({ ...prev, loading: true }));
    Promise.allSettled([getScore(), listCases()]).then((results) => {
      if (cancelled) return;
      const [scoreRes, casesRes] = results;

      const score =
        scoreRes.status === "fulfilled" ? (scoreRes.value).score : null;
      const scoreEvaluated =
        scoreRes.status === "fulfilled" ? isComplianceEvaluated(scoreRes.value) : false;
      const scoreExplanation =
        scoreRes.status === "fulfilled" && scoreEvaluated ? complianceExplanation(scoreRes.value) : null;
      const openCases = casesRes.status === "fulfilled" ? casesRes.value.data.filter(isCaseOpen) : null;
      const activeCasesCount = openCases ? openCases.length : null;
      const recentCases = (openCases ?? [])
        .slice()
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 5)
        .map(mapCaseDtoToFixture);
      const scoreErr =
        scoreRes.status === "rejected"
          ? scoreRes.reason instanceof Error
            ? scoreRes.reason
            : new Error(String(scoreRes.reason))
          : null;
      const casesErr =
        casesRes.status === "rejected"
          ? casesRes.reason instanceof Error
            ? casesRes.reason
            : new Error(String(casesRes.reason))
          : null;

      if (scoreErr) console.warn("[useDashboardData] /v1/score failed:", scoreErr);
      if (casesErr) console.warn("[useDashboardData] /v1/cases failed:", casesErr);

      setState({
        data: { score, scoreEvaluated, scoreExplanation, activeCasesCount, recentCases },
        loading: false,
        hadFailures: scoreErr !== null || casesErr !== null,
        errors: { score: scoreErr, cases: casesErr },
      });
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return { ...state, reload };
}

/**
 * Compliance score MVP — a real, explainable signal computed from the cabinet's
 * own cases (no stub, no fabricated value). For now it measures jurisdiction
 * coverage: the share of cases that have a jurisdiction assigned. A case without
 * a jurisdiction is a real data-completeness gap an avocat should close.
 *
 * Designed to grow: add more coverage ratios to `breakdown` and average them.
 */
export interface ComplianceInputs {
  totalCases: number;
  casesWithJurisdiction: number;
}

export interface ComplianceResult {
  score: number;
  breakdown: Record<string, number>;
}

export function computeComplianceScore(i: ComplianceInputs): ComplianceResult {
  const jurisdictionCoverage =
    i.totalCases === 0 ? 0 : Math.round((100 * i.casesWithJurisdiction) / i.totalCases);
  return {
    score: jurisdictionCoverage,
    breakdown: { jurisdiction_coverage: jurisdictionCoverage },
  };
}

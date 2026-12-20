import { describe, it, expect } from "vitest";
import { computeComplianceScore } from "../../src/scoring/compliance-score.js";

describe("computeComplianceScore", () => {
  it("is 0 when there are no cases", () => {
    expect(computeComplianceScore({ totalCases: 0, casesWithJurisdiction: 0 }).score).toBe(0);
  });

  it("is 100 when every case has a jurisdiction", () => {
    expect(computeComplianceScore({ totalCases: 6, casesWithJurisdiction: 6 }).score).toBe(100);
  });

  it("is the rounded jurisdiction-coverage ratio", () => {
    const r = computeComplianceScore({ totalCases: 4, casesWithJurisdiction: 3 });
    expect(r.score).toBe(75);
    expect(r.breakdown.jurisdiction_coverage).toBe(75);
  });
});

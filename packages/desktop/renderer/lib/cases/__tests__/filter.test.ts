import { describe, it, expect } from "vitest";
import { applyFilters, totalPieces } from "../filter";
import type { CaseFixture } from "@/lib/fixtures/cases";

function mk(id: string, client: string, pieces: number): CaseFixture {
  return { id, client, initials: "X", tone: "primary", ref: id, matter: "M", pieces, updated: "i" };
}
const CASES = [mk("a", "Bernard", 2), mk("b", "Lefèvre", 5)];

describe("cases filter (search-only)", () => {
  it("returns all cases for an empty query", () => {
    expect(applyFilters(CASES, "")).toHaveLength(2);
  });
  it("filters by client name (case-insensitive)", () => {
    expect(applyFilters(CASES, "bernard")).toEqual([CASES[0]]);
  });
  it("totalPieces sums real piece counts", () => {
    expect(totalPieces(CASES)).toBe(7);
  });
});

import { describe, it, expect, beforeEach } from "vitest";
import {
  CASE_REFERENCE_STORAGE_KEY,
  DEFAULT_CASE_REFERENCE_SETTINGS,
  formatCaseReference,
  loadCaseReferenceSettings,
  markCaseReferenceUsed,
  peekNextCaseReference,
  saveCaseReferenceSettings,
} from "../case-reference";

describe("formatCaseReference", () => {
  it("formats prefix, year and a 4-digit counter", () => {
    expect(formatCaseReference("AFF", 2026, 1)).toBe("AFF-2026-0001");
    expect(formatCaseReference("DOSS", 2026, 4522)).toBe("DOSS-2026-4522");
  });
});

describe("peekNextCaseReference", () => {
  it("returns the next unused reference for the current year", () => {
    expect(
      peekNextCaseReference({ prefix: "AFF", next: 1, year: 2026 }, 2026, []),
    ).toBe("AFF-2026-0001");
  });

  it("skips references already taken", () => {
    expect(
      peekNextCaseReference(
        { prefix: "AFF", next: 1, year: 2026 },
        2026,
        ["AFF-2026-0001", "AFF-2026-0002"],
      ),
    ).toBe("AFF-2026-0003");
  });

  it("resets the counter when the year rolls over", () => {
    expect(
      peekNextCaseReference({ prefix: "AFF", next: 42, year: 2025 }, 2026, []),
    ).toBe("AFF-2026-0001");
  });
});

describe("markCaseReferenceUsed", () => {
  it("bumps next past the used number when the pattern matches", () => {
    const next = markCaseReferenceUsed(
      { prefix: "AFF", next: 1, year: 2026 },
      "AFF-2026-0001",
      2026,
    );
    expect(next).toEqual({ prefix: "AFF", next: 2, year: 2026 });
  });

  it("jumps ahead if the avocat typed a higher number", () => {
    const next = markCaseReferenceUsed(
      { prefix: "AFF", next: 2, year: 2026 },
      "AFF-2026-0040",
      2026,
    );
    expect(next.next).toBe(41);
  });

  it("still increments when the used ref does not match the pattern", () => {
    const next = markCaseReferenceUsed(
      { prefix: "AFF", next: 3, year: 2026 },
      "2024/0147",
      2026,
    );
    expect(next.next).toBe(4);
  });
});

describe("load/save CaseReferenceSettings", () => {
  beforeEach(() => {
    localStorage.removeItem(CASE_REFERENCE_STORAGE_KEY);
  });

  it("returns defaults when nothing is stored", () => {
    expect(loadCaseReferenceSettings()).toEqual(DEFAULT_CASE_REFERENCE_SETTINGS);
  });

  it("persists prefix and counter", () => {
    saveCaseReferenceSettings({ prefix: "DOSS", next: 12, year: 2026 });
    expect(loadCaseReferenceSettings()).toEqual({
      prefix: "DOSS",
      next: 12,
      year: 2026,
    });
  });

  it("falls back to defaults on corrupt storage", () => {
    localStorage.setItem(CASE_REFERENCE_STORAGE_KEY, "{nope");
    expect(loadCaseReferenceSettings()).toEqual(DEFAULT_CASE_REFERENCE_SETTINGS);
  });
});

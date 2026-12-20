import { describe, expect, it } from "vitest";
import { shouldCheckNow, decideAutoUpdate, packUpdateCheckApplies, summarizeUpdateCheck } from "../electron/legal-pack-auto-update.js";

describe("packUpdateCheckApplies", () => {
  it("France with the online library in service: the local pack update is no longer checked", () => {
    expect(packUpdateCheckApplies({ jurisdictionId: "FR", onlineLibraryInService: true })).toBe(false);
  });
  it("online library switched off by the operator: checked as before", () => {
    expect(packUpdateCheckApplies({ jurisdictionId: "FR", onlineLibraryInService: false })).toBe(true);
  });
  it("another jurisdiction is not served online: checked as before", () => {
    expect(packUpdateCheckApplies({ jurisdictionId: "CA-QC", onlineLibraryInService: true })).toBe(true);
  });
});

describe("shouldCheckNow", () => {
  it("checks when never checked before", () => {
    expect(shouldCheckNow({ lastCheckMs: null, nowMs: 1_000, intervalMs: 6 * 3600_000 })).toBe(true);
  });
  it("waits until the interval elapses", () => {
    expect(shouldCheckNow({ lastCheckMs: 1_000, nowMs: 1_000 + 60_000, intervalMs: 6 * 3600_000 })).toBe(false);
    expect(shouldCheckNow({ lastCheckMs: 1_000, nowMs: 1_000 + 6 * 3600_000, intervalMs: 6 * 3600_000 })).toBe(true);
  });
});

describe("decideAutoUpdate", () => {
  const base = { updatesAllowed: true,
    plan: { action: "update", targetVersion: "2026.06.02", totalBytes: 5_000_000_000 } } as const;
  it("offers an update when entitled and a newer version exists", () => {
    expect(decideAutoUpdate(base)).toEqual({ kind: "offer", targetVersion: "2026.06.02", totalBytes: 5_000_000_000 });
  });
  it("offers when an install (no pack yet) is available", () => {
    expect(decideAutoUpdate({ ...base, plan: { action: "install", targetVersion: "2026.06.02", totalBytes: 5_000_000_000 } }))
      .toEqual({ kind: "offer", targetVersion: "2026.06.02", totalBytes: 5_000_000_000 });
  });
  it("suppresses the offer when the subscription does not allow updates", () => {
    expect(decideAutoUpdate({ ...base, updatesAllowed: false })).toEqual({ kind: "skip", reason: "not_entitled" });
  });
  it("does nothing when already current", () => {
    expect(decideAutoUpdate({ ...base, plan: { action: "none", targetVersion: "2026.06.02", totalBytes: 0 } }))
      .toEqual({ kind: "skip", reason: "current" });
  });
});

describe("summarizeUpdateCheck (on-demand check mapping)", () => {
  it("reports an available + entitled update with installed (rollback) version", () => {
    expect(
      summarizeUpdateCheck({
        updatesAllowed: true,
        plan: { action: "update", targetVersion: "2026.06", totalBytes: 3_600_000_000, rollbackVersion: "2026.05" },
      }),
    ).toEqual({ currentVersion: "2026.05", updateAvailable: true, targetVersion: "2026.06", totalBytes: 3_600_000_000, updatesAllowed: true });
  });

  it("flags an available update as NOT available when the subscription is not entitled", () => {
    expect(
      summarizeUpdateCheck({
        updatesAllowed: false,
        plan: { action: "update", targetVersion: "2026.06", totalBytes: 3_600_000_000, rollbackVersion: "2026.05" },
      }),
    ).toEqual({ currentVersion: "2026.05", updateAvailable: false, targetVersion: null, totalBytes: 0, updatesAllowed: false });
  });

  it("reports up-to-date with the current version when the pack is current", () => {
    expect(
      summarizeUpdateCheck({
        updatesAllowed: true,
        plan: { action: "none", targetVersion: "2026.05", totalBytes: 0, rollbackVersion: null },
      }),
    ).toEqual({ currentVersion: "2026.05", updateAvailable: false, targetVersion: null, totalBytes: 0, updatesAllowed: true });
  });

  it("reports a first install (no pack yet) as available when entitled, currentVersion null", () => {
    expect(
      summarizeUpdateCheck({
        updatesAllowed: true,
        plan: { action: "install", targetVersion: "2026.06", totalBytes: 1_000, rollbackVersion: null },
      }),
    ).toEqual({ currentVersion: null, updateAvailable: true, targetVersion: "2026.06", totalBytes: 1_000, updatesAllowed: true });
  });
});

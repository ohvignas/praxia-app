import { describe, expect, it } from "vitest";

import { planDeltaOrFull } from "../src/delta-planner.js";

const index = { deltas: [{ fromVersion: "2026.06.01", toVersion: "2026.06.02", path: "delta/2026.06.01-2026.06.02" }] };

describe("planDeltaOrFull", () => {
  it("chooses delta when a direct installed->target hop exists", () => {
    expect(planDeltaOrFull({ installedVersion: "2026.06.01", targetVersion: "2026.06.02", index })).toEqual({
      mode: "delta",
      path: "delta/2026.06.01-2026.06.02",
    });
  });

  it("falls back to full when no direct hop exists (multi-version gap)", () => {
    expect(planDeltaOrFull({ installedVersion: "2026.05.01", targetVersion: "2026.06.02", index })).toEqual({
      mode: "full",
    });
  });

  it("falls back to full when nothing is installed", () => {
    expect(planDeltaOrFull({ installedVersion: null, targetVersion: "2026.06.02", index })).toEqual({ mode: "full" });
  });

  it("falls back to full when the index is missing/empty", () => {
    expect(planDeltaOrFull({ installedVersion: "2026.06.01", targetVersion: "2026.06.02", index: null })).toEqual({
      mode: "full",
    });
    expect(
      planDeltaOrFull({ installedVersion: "2026.06.01", targetVersion: "2026.06.02", index: { deltas: [] } }),
    ).toEqual({ mode: "full" });
  });

  it("falls back to full when installed already equals target", () => {
    expect(planDeltaOrFull({ installedVersion: "2026.06.02", targetVersion: "2026.06.02", index })).toEqual({
      mode: "full",
    });
  });
});

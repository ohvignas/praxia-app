import { describe, expect, it } from "vitest";

import { assessLegalPackFreshness } from "../src/index.js";

describe("legal pack freshness", () => {
  it("treats the current France DILA snapshot as fresh inside the daily window", () => {
    expect(
      assessLegalPackFreshness({
        jurisdictionId: "FR",
        sourceSnapshot: [
          {
            sourceId: "dila-legifrance-open-data",
            checkedAt: "2026-05-22T00:00:00.000Z",
            upstreamVersion: "LEGI_20260521-213511.tar.gz",
          },
        ],
        now: new Date("2026-05-22T18:00:00.000Z"),
      }),
    ).toMatchObject({
      status: "fresh",
      sourceId: "dila-legifrance-open-data",
      updateCadence: "daily",
    });
  });

  it("marks a daily legal pack stale after its update window", () => {
    expect(
      assessLegalPackFreshness({
        jurisdictionId: "FR",
        sourceSnapshot: [
          {
            sourceId: "dila-legifrance-open-data",
            checkedAt: "2026-05-20T00:00:00.000Z",
            upstreamVersion: "LEGI_20260519-213511.tar.gz",
          },
        ],
        now: new Date("2026-05-22T18:00:00.000Z"),
      }),
    ).toMatchObject({
      status: "stale",
      reason: "source snapshot is older than daily freshness window",
    });
  });

  it("returns unknown when no source snapshot is available", () => {
    expect(
      assessLegalPackFreshness({
        jurisdictionId: "FR",
        sourceSnapshot: [],
        now: new Date("2026-05-22T18:00:00.000Z"),
      }),
    ).toMatchObject({
      status: "unknown",
      reason: "no source snapshot available",
    });
  });
});

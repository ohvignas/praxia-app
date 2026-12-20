import { listLegalSourceCatalogForJurisdiction, type LegalUpdateCadence } from "./source-catalog.js";
import type { JurisdictionId, LegalPackManifest } from "./types.js";

export type LegalFreshnessStatus = "fresh" | "stale" | "unknown";

export interface LegalPackFreshness {
  status: LegalFreshnessStatus;
  sourceId: string | null;
  checkedAt: string | null;
  updateCadence: LegalUpdateCadence | null;
  ageHours: number | null;
  maxAgeHours: number | null;
  reason: string;
}

export function assessLegalPackFreshness(input: {
  jurisdictionId: JurisdictionId;
  sourceSnapshot: LegalPackManifest["sourceSnapshot"] | undefined;
  now?: Date;
}): LegalPackFreshness {
  const latest = latestSnapshot(input.sourceSnapshot ?? []);
  if (!latest) {
    return {
      status: "unknown",
      sourceId: null,
      checkedAt: null,
      updateCadence: null,
      ageHours: null,
      maxAgeHours: null,
      reason: "no source snapshot available",
    };
  }

  const source = listLegalSourceCatalogForJurisdiction(input.jurisdictionId).find(
    (entry) => entry.sourceId === latest.sourceId,
  );
  if (!source) {
    return {
      status: "unknown",
      sourceId: latest.sourceId,
      checkedAt: latest.checkedAt,
      updateCadence: null,
      ageHours: null,
      maxAgeHours: null,
      reason: "source is not in the legal source catalog",
    };
  }

  const checkedAt = new Date(latest.checkedAt);
  if (Number.isNaN(checkedAt.getTime())) {
    return {
      status: "unknown",
      sourceId: latest.sourceId,
      checkedAt: latest.checkedAt,
      updateCadence: source.updateCadence,
      ageHours: null,
      maxAgeHours: null,
      reason: "source snapshot date is invalid",
    };
  }

  const now = input.now ?? new Date();
  const ageHours = Math.max(0, (now.getTime() - checkedAt.getTime()) / 3_600_000);
  const maxAgeHours = freshnessWindowHours(source.updateCadence);
  const status: LegalFreshnessStatus = ageHours <= maxAgeHours ? "fresh" : "stale";
  return {
    status,
    sourceId: latest.sourceId,
    checkedAt: latest.checkedAt,
    updateCadence: source.updateCadence,
    ageHours,
    maxAgeHours,
    reason:
      status === "fresh"
        ? `source snapshot is inside ${source.updateCadence} freshness window`
        : `source snapshot is older than ${source.updateCadence} freshness window`,
  };
}

function latestSnapshot(sourceSnapshot: LegalPackManifest["sourceSnapshot"]): LegalPackManifest["sourceSnapshot"][number] | null {
  return [...sourceSnapshot].sort((left, right) => right.checkedAt.localeCompare(left.checkedAt))[0] ?? null;
}

function freshnessWindowHours(cadence: LegalUpdateCadence): number {
  switch (cadence) {
    case "hourly":
      return 3;
    case "daily":
      return 36;
    case "weekly":
      return 10 * 24;
    case "biweekly":
      return 21 * 24;
    case "monthly":
      return 45 * 24;
    case "manual":
      return 365 * 24;
  }
}

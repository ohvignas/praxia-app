import {
  assessLegalPackFreshness,
  listInstalledLegalPacks,
  searchLegalPack,
  type JurisdictionId,
} from "@praxia/legal-knowledge";

import type { PraxiaOutcome } from "../context.js";
import type {
  LegalKnowledgeSearchResponse,
  LegalKnowledgeStatusResponse,
} from "./types.js";

export async function handleGetLegalKnowledgeStatus(input: {
  dataRoot: string;
  selectedJurisdictionId: JurisdictionId | null;
  now?: Date;
}): Promise<PraxiaOutcome<LegalKnowledgeStatusResponse>> {
  const installed = await listInstalledLegalPacks(input.dataRoot);
  const pack = installed.find((entry) => entry.jurisdictionId === input.selectedJurisdictionId) ?? null;
  const freshness =
    input.selectedJurisdictionId && pack
      ? assessLegalPackFreshness({
          jurisdictionId: input.selectedJurisdictionId,
          sourceSnapshot: pack.sourceSnapshot,
          ...(input.now ? { now: input.now } : {}),
        })
      : null;

  return {
    ok: true,
    status: 200,
    body: {
      selected_jurisdiction_id: input.selectedJurisdictionId,
      installed: pack !== null,
      stale: freshness?.status === "stale",
      freshness,
      pack,
    },
  };
}

export async function handleSearchLegalKnowledge(input: {
  dataRoot: string;
  jurisdictionId: JurisdictionId;
  query: string;
}): Promise<PraxiaOutcome<LegalKnowledgeSearchResponse>> {
  return {
    ok: true,
    status: 200,
    body: {
      data: await searchLegalPack({
        dataRoot: input.dataRoot,
        jurisdictionId: input.jurisdictionId,
        query: input.query,
        limit: 5,
      }),
    },
  };
}

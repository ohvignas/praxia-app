import { describe, expect, it } from "vitest";

import { parseLegalPackManifest } from "./manifest.js";

describe("manifest clientSearchIndex + .gz artifacts", () => {
  it("accepts clientSearchIndex flag and .gz artifact paths", () => {
    const m = parseLegalPackManifest({
      packId: "fr-official",
      jurisdictionId: "FR",
      version: "2026.06.05",
      generatedAt: "2026-06-05T00:00:00.000Z",
      minAppVersion: "0.1.0",
      coverage: {
        label: "France officielle",
        canonicalNotice: "Vérifier la source officielle.",
        jurisdictions: ["FR"],
        sourceKinds: ["statute"],
      },
      sourceSnapshot: [
        { sourceId: "s1", checkedAt: "2026-06-05T00:00:00.000Z", upstreamVersion: "v1" },
      ],
      clientSearchIndex: true,
      artifacts: [{ path: "documents.jsonl.gz", sha256: "0".repeat(64), bytes: 10, role: "documents" }],
    });
    expect(m.clientSearchIndex).toBe(true);
    expect(m.artifacts[0]?.path).toBe("documents.jsonl.gz");
  });
});

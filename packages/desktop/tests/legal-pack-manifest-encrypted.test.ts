import { describe, expect, it } from "vitest";

import { __test__parseLegalPackManifest as parse } from "../electron/legal-pack-manager.js";

const base = {
  packId: "fr-legal",
  jurisdictionId: "FR",
  version: "2026.07.01",
  generatedAt: "2026-07-01T00:00:00Z",
  minAppVersion: "0.1.9",
  coverage: {
    label: "x",
    canonicalNotice: "y",
    jurisdictions: ["FR"],
    sourceKinds: ["statute"],
  },
  sourceSnapshot: [{ sourceId: "legi", checkedAt: "2026-07-01T00:00:00Z", upstreamVersion: "1" }],
  artifacts: [{ path: "chunks.jsonl.gz", sha256: "a".repeat(64), bytes: 1, role: "index" }],
};

describe("parseLegalPackManifest encrypted flag", () => {
  it("preserves encrypted:true", () => {
    expect(parse({ ...base, encrypted: true }).encrypted).toBe(true);
  });
  it("leaves encrypted undefined when absent", () => {
    expect(parse(base).encrypted).toBeUndefined();
  });
  it("rejects a non-boolean encrypted", () => {
    expect(() => parse({ ...base, encrypted: "yes" })).toThrow();
  });
});
